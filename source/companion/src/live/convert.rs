//! How ffmpeg is asked: hand the picture on as it is when every browser can show it, otherwise convert it,
//! on the graphics card if there is a way.
use crate::media::ffmpeg::{Ffmpeg, Probe};
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, time::Duration};
use tokio::{process::{Child, Command}, sync::OnceCell, time::timeout};

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum Quality { #[default] Best, Medium, Small }

impl Quality {
    /// Height, bits a second for the picture, and for the sound.
    pub fn limits(self) -> (u32, u32, &'static str) {
        match self { Self::Best => (1080, 8_000, "160k"), Self::Medium => (720, 3_000, "128k"), Self::Small => (480, 1_200, "96k") }
    }
}

/// Above this many kilobits a second converting is kinder to the Wi-Fi than handing it on.
const TOO_MUCH: u32 = 25_000;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Way {
    Copy,
    /// Picture stays on the NVIDIA card from start to end.
    Nvidia,
    /// Read by the graphics card, made smaller here, written by this encoder.
    Card(&'static str),
    /// Only written by it. With two graphics cards, one may refuse pictures the other one read.
    Encoder(&'static str),
    /// The last way. Smaller, so that a slow PC keeps up.
    Processor,
}

impl Way {
    pub fn name(self) -> &'static str {
        match self { Self::Copy => "copy", Self::Nvidia | Self::Card(_) | Self::Encoder(_) => "card", Self::Processor => "processor" }
    }
}

/// The first encoder that really works on this PC. Being in the list of ffmpeg says nothing.
async fn encoder(ffmpeg: &Ffmpeg) -> Option<&'static str> {
    static FOUND: OnceCell<Option<&str>> = OnceCell::const_new();
    *FOUND.get_or_init(|| async {
        for name in ["h264_nvenc", "h264_qsv", "h264_amf"] {
            let mut command = ffmpeg.bare();
            command.args(["-hide_banner", "-nostdin", "-f", "lavfi", "-i", "color=s=640x360:r=24", "-frames:v", "3", "-pix_fmt", "nv12", "-c:v", name, "-f", "null", "-"]);
            if matches!(timeout(Duration::from_secs(8), command.output()).await, Ok(Ok(output)) if output.status.success()) { return Some(name); }
        }
        None
    }).await
}

/// What to try, best first. If one brings nothing, the next one gets its turn.
///
/// `even` is for pieces that are all equally long: those have to be made new, a copied film starts anew where it likes.
pub async fn ways(ffmpeg: &Ffmpeg, probe: &Probe, quality: Quality, even: bool) -> Vec<Way> {
    let mut ways = Vec::new();
    let fits = probe.height.is_some_and(|height| height <= 1088) && probe.width.is_some_and(|width| width <= 1920);
    if !even && quality == Quality::Best && probe.plain && fits && probe.rate.is_none_or(|rate| rate <= TOO_MUCH) { ways.push(Way::Copy); }
    match encoder(ffmpeg).await {
        Some("h264_nvenc") => ways.extend([Way::Nvidia, Way::Card("h264_nvenc"), Way::Encoder("h264_nvenc")]),
        Some(name) => ways.extend([Way::Card(name), Way::Encoder(name)]),
        None => {}
    }
    ways.push(Way::Processor);
    ways
}

/// Colors for a normal screen, from HDR.
fn normal_colors(curve: &str) -> String {
    format!("zscale=tin={curve}:pin=bt2020:min=bt2020nc:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p")
}

fn picture(command: &mut Command, ffmpeg: &Ffmpeg, probe: &Probe, way: Way, quality: Quality, grid: Option<&str>) {
    if way == Way::Copy { command.args(["-c:v", "copy"]); return; }
    let (mut height, mut rate, _) = quality.limits();
    if way == Way::Processor && height > 720 { (height, rate, _) = Quality::Medium.limits(); }
    // Never larger than it is, and even, as the format wants.
    let height = probe.height.map_or(height, |own| own.min(height)) & !1;
    let curve = probe.hdr.filter(|_| ffmpeg.hdr);
    let filter = match (way, curve) {
        (Way::Nvidia, None) => format!("scale_cuda=w=-2:h={height}:format=yuv420p"),
        (Way::Nvidia, Some(curve)) => format!("scale_cuda=w=-2:h={height}:format=p010le,hwdownload,format=p010le,{}", normal_colors(curve)),
        (_, None) => format!("yadif=deint=interlaced,scale=-2:{height}:flags=bilinear,format=yuv420p"),
        (_, Some(curve)) => format!("scale=-2:{height}:flags=bilinear,{}", normal_colors(curve)),
    };
    let (rate, most, room) = (format!("{rate}k"), format!("{}k", rate * 3 / 2), format!("{}k", rate * 2));
    // A new start every two seconds: that is how long a piece gets.
    let group = (probe.fps.unwrap_or(24.0) * 2.0).round().clamp(20.0, 240.0).to_string();
    command.args(["-vf", &filter, "-b:v", &rate, "-maxrate", &most, "-bufsize", &room]);
    match grid {
        // Whole pictures exactly where the pieces begin, and nowhere else.
        Some(moments) => {
            command.args(["-force_key_frames", moments, "-g", "1000", "-bf", "0"]);
            if matches!(way, Way::Nvidia | Way::Card("h264_nvenc") | Way::Encoder("h264_nvenc")) { command.args(["-forced-idr", "1", "-no-scenecut", "1"]); }
            else if way == Way::Processor && ffmpeg.x264 { command.args(["-sc_threshold", "0"]); }
        }
        None => { command.args(["-g", &group]); }
    }
    match way {
        Way::Nvidia | Way::Card("h264_nvenc") | Way::Encoder("h264_nvenc") => { command.args(["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-profile:v", "high"]); }
        Way::Card(name) | Way::Encoder(name) => { command.args(["-c:v", name]); }
        _ if ffmpeg.x264 => { command.args(["-c:v", "libx264", "-preset", "superfast", "-profile:v", "high", "-threads", "4"]); }
        _ => { command.args(["-c:v", "h264_mf"]); }
    }
}

/// Which captions inside the film come out too: one beside the picture, or several into a file each.
#[derive(Clone, Copy)]
pub enum Words<'a> { None, Beside(usize), Files(&'a [(usize, PathBuf)]) }

/// Starts it. The mp4 comes out of its standard output, in pieces that each begin with a whole picture and
/// carry the time they have in the film. When nobody reads on, ffmpeg waits by itself and costs nothing.
pub fn start(ffmpeg: &Ffmpeg, url: &str, probe: &Probe, sound: usize, from: f64, way: Way, quality: Quality, grid: Option<&str>, words: Words) -> std::io::Result<Child> {
    let mut before = vec!["-loglevel", if matches!(words, Words::Beside(_)) { "quiet" } else { "error" }, "-copyts", "-start_at_zero", "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5", "-filter_threads", "2"];
    match way {
        // Copying begins at the whole picture before the moment, and so should the sound.
        Way::Copy => before.push("-noaccurate_seek"),
        Way::Nvidia => before.extend(["-threads", "1", "-hwaccel", "cuda", "-hwaccel_output_format", "cuda"]),
        Way::Card(_) => before.extend(["-threads", "2", "-hwaccel", "d3d11va"]),
        Way::Encoder(_) => before.extend(["-threads", "4"]),
        Way::Processor => before.extend(["-threads", "4", "-hwaccel", "d3d11va"]),
    }
    let mut command = ffmpeg.open(url, Some(from), &before);
    command.args(["-map", "0:v:0", "-map", &format!("0:a:{sound}?"), "-map_metadata", "-1", "-map_chapters", "-1"]);
    picture(&mut command, ffmpeg, probe, way, quality, grid);
    command.args(["-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", quality.limits().2])
        .args(["-avoid_negative_ts", "disabled", "-max_muxing_queue_size", "4096", "-video_track_timescale", "90000"])
        .args(["-movflags", "frag_keyframe+delay_moov+default_base_moof+frag_discont+negative_cts_offsets", "-f", "mp4", "pipe:1"]);
    // The captions of this stretch come out beside the picture, so the film is read only once.
    let text = |command: &mut Command, number: usize| { command.args(["-map", &format!("0:s:{number}"), "-c:s", "webvtt", "-avoid_negative_ts", "disabled", "-flush_packets", "1", "-f", "webvtt"]); };
    match words {
        Words::None => {}
        Words::Beside(number) => { text(&mut command, number); command.arg("pipe:2").stderr(std::process::Stdio::piped()); }
        Words::Files(files) => for (number, file) in files { text(&mut command, *number); command.arg("-y").arg(file); }
    }
    command.spawn()
}
