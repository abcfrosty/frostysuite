//! Finds ffmpeg and runs it: never through a shell, only for http(s) addresses, below normal priority,
//! and ended as soon as nobody waits for it anymore.
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{process::{Child, Command}, time::timeout};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const BELOW_NORMAL: u32 = 0x0000_4000;

#[link(name = "kernel32")]
extern "system" { fn SetErrorMode(mode: u32) -> u32; }

#[derive(Clone)]
pub struct Ffmpeg {
    path: PathBuf,
    /// Can turn HDR into normal colors.
    pub hdr: bool,
    pub x264: bool,
}

/// What is inside a video, as far as it matters here.
#[derive(Debug, Default, PartialEq)]
pub struct Probe {
    pub length: Option<f64>,
    pub fps: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// Kilobits a second, picture and sound together.
    pub rate: Option<u32>,
    /// H.264 the way every browser can show it.
    pub plain: bool,
    /// The name of the brightness curve when it is HDR.
    pub hdr: Option<&'static str>,
    pub sounds: Vec<Sound>,
    /// The captions inside, in the order of the file. False for those that are pictures instead of text.
    pub words: Vec<bool>,
    /// The language and the title of each of them, empty when the film doesn't say.
    pub names: Vec<(String, String)>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Sound { Mono, Stereo, Center }

fn command(path: &Path) -> Command {
    let mut command = Command::new(path);
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null())
        .kill_on_drop(true)
        .creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL);
    command
}

fn candidates() -> Vec<PathBuf> {
    let mut folders = Vec::new();
    // Beside the companion itself, in case it ever ships with its own.
    folders.extend(std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.to_path_buf())));
    folders.extend(std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).filter(|folder| folder.is_absolute()));
    if let Some(programs) = std::env::var_os("LOCALAPPDATA").map(|local| PathBuf::from(local).join("Programs")) {
        folders.push(programs.join("StremioService"));
        folders.push(programs.join("Stremio"));
    }
    folders.into_iter().map(|folder| folder.join("ffmpeg.exe")).filter(|path| path.is_file()).collect()
}

static FOUND: tokio::sync::Mutex<Option<Ffmpeg>> = tokio::sync::Mutex::const_new(None);

/// Looked up on first use. One that can't start (some installs miss their libraries) is passed over.
pub async fn find() -> Option<Ffmpeg> {
    let mut found = FOUND.lock().await;
    if found.as_ref().is_some_and(|ffmpeg| ffmpeg.path.is_file()) { return found.clone(); }
    *found = None;
    // Without this, Windows shows a box on screen for a program that misses a library.
    unsafe { SetErrorMode(1 | 2); }
    for path in candidates() {
        let Ok(Ok(output)) = timeout(Duration::from_secs(10), command(&path).arg("-version").output()).await else { continue };
        if !output.status.success() { continue; }
        let text = String::from_utf8_lossy(&output.stdout);
        let ffmpeg = Ffmpeg { path, hdr: text.contains("--enable-libzimg"), x264: text.contains("--enable-libx264") };
        let complete = ffmpeg.hdr && ffmpeg.x264;
        if complete || found.is_none() { *found = Some(ffmpeg); }
        if complete { break; }
    }
    found.clone()
}

/// Only web addresses. Everything ffmpeg gets is one argument, so nothing in it can turn into an option or a command.
pub fn is_web_address(url: &str) -> bool {
    let start = url.get(..8).unwrap_or_default().to_ascii_lowercase();
    (start.starts_with("http://") || start == "https://") && url.len() < 8192 && !url.chars().any(|c| c.is_control() || c.is_whitespace())
}

impl Ffmpeg {
    /// Without a video, for trying what it can do.
    pub fn bare(&self) -> Command { command(&self.path) }

    /// `place` is where to start, in seconds. Seeking before opening skips straight there.
    pub fn open(&self, url: &str, place: Option<f64>, before: &[&str]) -> Command {
        let mut command = command(&self.path);
        command.args(["-hide_banner", "-nostdin", "-nostats", "-protocol_whitelist", "http,https,tcp,tls,crypto,httpproxy", "-rw_timeout", "15000000"]).args(before);
        if let Some(place) = place { command.args(["-ss", &format!("{:.4}", place.max(0.0))]); }
        command.args(["-i", url]);
        command
    }

    /// Remembers the last few videos.
    pub async fn probe(&self, url: &str) -> Option<Arc<Probe>> {
        static KNOWN: Mutex<Vec<(String, Arc<Probe>)>> = Mutex::new(Vec::new());
        if let Some((_, probe)) = KNOWN.lock().unwrap().iter().find(|(known, _)| known == url) { return Some(probe.clone()); }
        let output = timeout(Duration::from_secs(20), self.open(url, None, &[]).stderr(Stdio::piped()).output()).await.ok()?.ok()?;
        let probe = Arc::new(read_probe(&String::from_utf8_lossy(&output.stderr))?);
        let mut known = KNOWN.lock().unwrap();
        if known.len() >= 4 { known.remove(0); }
        known.push((url.to_string(), probe.clone()));
        Some(probe)
    }

    fn picture_filter(&self, probe: &Probe, width: Option<u32>) -> String {
        let mut filters = Vec::new();
        if let Some(width) = width { filters.push(format!("scale='min({width},iw)':-2")); }
        if let (Some(curve), true) = (probe.hdr, self.hdr) {
            filters.push(format!("zscale=tin={curve}:pin=bt2020:min=bt2020nc:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"));
        }
        if filters.is_empty() { "null".into() } else { filters.join(",") }
    }

    /// A jpg. `exact` is that very picture, otherwise the closest one that needs no work to get.
    pub async fn frame(&self, url: &str, probe: &Probe, at: f64, width: Option<u32>, exact: bool) -> Option<Vec<u8>> {
        let end = probe.length.unwrap_or(f64::INFINITY);
        if let Some(picture) = self.frame_at(url, probe, at.min(end - 0.05), width, exact).await { return Some(picture); }
        // The picture often ends a little before the sound does.
        if at < end - 3.0 { return None; }
        self.frame_at(url, probe, end - 3.0, width, exact).await
    }

    async fn frame_at(&self, url: &str, probe: &Probe, mut at: f64, width: Option<u32>, exact: bool) -> Option<Vec<u8>> {
        let mut before = vec!["-threads", "2"];
        if exact {
            // On screen is the picture that began before this moment, ffmpeg starts with the next one.
            at -= 1.0 / probe.fps.unwrap_or(24.0) - 0.0006;
        } else {
            before.extend(["-noaccurate_seek", "-skip_frame", "nokey"]);
        }
        let mut command = self.open(url, Some(at), &before);
        command.args(["-map", "0:v:0", "-frames:v", "1", "-vf", &self.picture_filter(probe, width)])
            .args(["-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-q:v", if width.is_some() { "4" } else { "2" }, "-f", "image2pipe", "pipe:1"]);
        let output = timeout(Duration::from_secs(if exact { 30 } else { 8 }), command.output()).await.ok()?.ok()?;
        (!output.stdout.is_empty()).then_some(output.stdout)
    }

    /// Writes an mp4 that plays everywhere. Made new instead of copied, that is what makes the cuts precise.
    pub fn clip(&self, url: &str, probe: &Probe, audio: usize, start: f64, length: f64, file: &Path) -> std::io::Result<Child> {
        let mut command = self.open(url, Some(start), &["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5", "-threads", "4"]);
        command.args(["-t", &format!("{length:.3}"), "-map", "0:v:0", "-map", &format!("0:a:{audio}?"), "-map_metadata", "-1", "-map_chapters", "-1"])
            .args(["-vf", &self.picture_filter(probe, Some(1920)), "-pix_fmt", "yuv420p"]);
        if self.x264 { command.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-threads", "4"]); }
        else { command.args(["-c:v", "h264_mf", "-b:v", "10M"]); }
        command.args(["-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", "-progress", "pipe:1", "-f", "mp4", "-y"]).arg(file);
        command.spawn()
    }

    /// The sound of one stretch at 16000 samples a second: where voices sit, and what is around them (if known).
    pub async fn sound(&self, url: &str, audio: usize, sound: Sound, start: f64, length: f64) -> Option<(Vec<f32>, Vec<f32>)> {
        let split = match sound {
            Sound::Mono => "aformat=channel_layouts=mono",
            Sound::Stereo => "aformat=channel_layouts=stereo,pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0-0.5*c1",
            // Films keep nearly all talking in the center speaker.
            Sound::Center => "pan=stereo|c0=FC|c1=0.5*FL+0.5*FR",
        };
        let mut command = self.open(url, Some(start), &["-vn", "-sn", "-dn"]);
        command.args(["-t", &format!("{length:.3}"), "-map", &format!("0:a:{audio}"), "-af", &format!("{split},aresample=16000:async=1:first_pts=0"), "-f", "f32le", "pipe:1"]);
        let output = timeout(Duration::from_secs(90), command.output()).await.ok()?.ok()?;
        let samples: Vec<f32> = output.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
        if samples.len() < 16000 * 5 { return None; }
        if sound == Sound::Mono { return Some((samples, Vec::new())); }
        let (voice, around): (Vec<f32>, Vec<f32>) = samples.chunks_exact(2).map(|pair| (pair[0], pair[1])).unzip();
        if sound == Sound::Stereo { return Some((voice, around)); }
        // Some surround sound has nothing at all in the center.
        let empty = voice.iter().all(|sample| sample.abs() < 1e-5);
        Some((if empty { around } else { voice }, Vec::new()))
    }
}

/// Reads what ffmpeg says about a video. None when it could not open it.
fn read_probe(text: &str) -> Option<Probe> {
    let streams = |kind: &'static str| text.lines().filter(move |line| line.trim_start().starts_with("Stream #") && line.contains(kind));
    let video = streams(": Video:").next();
    if video.is_none() && streams(": Audio:").next().is_none() { return None; }
    let video = video.unwrap_or_default();
    let clock = text.lines().find_map(|line| line.trim_start().strip_prefix("Duration: ")).and_then(|rest| rest.split(',').next()).unwrap_or_default();
    let length = clock.split(':').try_fold(0.0, |sum, part| part.trim().parse::<f64>().ok().map(|value| sum * 60.0 + value)).filter(|length| *length > 0.0);
    let size = video.split(", ").find_map(|part| {
        let (width, height) = part.split(' ').next()?.split_once('x')?;
        Some((width.parse::<u32>().ok()?, height.parse::<u32>().ok()?))
    });
    Some(Probe {
        length,
        fps: video.split(", ").find_map(|part| part.strip_suffix(" fps")?.parse().ok()).filter(|fps| *fps > 1.0),
        width: size.map(|(width, _)| width),
        height: size.map(|(_, height)| height),
        rate: text.lines().find(|line| line.trim_start().starts_with("Duration: ")).and_then(|line| line.split_once("bitrate: ")?.1.split(' ').next()?.parse().ok()),
        plain: video.contains(" h264 ") && ["yuv420p(", "yuv420p,", "yuvj420p(", "yuvj420p,"].iter().any(|format| video.contains(format))
            && !video.contains("top first") && !video.contains("bottom first") && !video.contains("top coded") && !video.contains("bottom coded"),
        hdr: ["smpte2084", "arib-std-b67"].into_iter().find(|curve| video.contains(curve)),
        // One for each language or version, in the order of the file.
        sounds: streams(": Audio:").map(|audio| {
            if audio.contains(" Hz, mono") { Sound::Mono }
            else if ["Hz, 5.1", "Hz, 7.1", "Hz, 6.1", "Hz, 5.0"].iter().any(|layout| audio.contains(layout)) { Sound::Center }
            else { Sound::Stereo }
        }).collect(),
        words: streams(": Subtitle:").map(|words| ["subrip", "srt", "ass", "ssa", "mov_text", "webvtt", "text"].iter().any(|kind| words.split(": Subtitle: ").nth(1).is_some_and(|rest| rest.split([' ', ',']).next() == Some(kind)))).collect(),
        names: names(text),
    })
}

/// What the captions inside are called. The title stands below its stream, before the next one.
fn names(text: &str) -> Vec<(String, String)> {
    let mut found: Vec<(String, String)> = Vec::new();
    let mut ours = false;
    for line in text.lines().map(str::trim) {
        if let Some(stream) = line.strip_prefix("Stream #") {
            let about = stream.split_once(": Subtitle:").map(|(about, _)| about);
            ours = about.is_some();
            if let Some(about) = about { found.push((about.split_once('(').and_then(|(_, rest)| rest.split(')').next()).filter(|language| *language != "und").unwrap_or_default().into(), String::new())); }
        } else if let (true, Some((key, value))) = (ours, line.split_once(" : ")) {
            if let Some(last) = found.last_mut().filter(|_| key.trim() == "title") { last.1 = value.trim().into(); }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_addresses() {
        for good in ["http://127.0.0.1:11470/a/0", "HTTPS://example.com/a?b=c"] { assert!(is_web_address(good), "{good}"); }
        for bad in ["", "file:///c:/a.mp4", "C:/a.mp4", "-version", "concat:http://a", "http://a b", "http://a\n", "ftp://a", "https:/a"] { assert!(!is_web_address(bad), "{bad}"); }
    }

    #[test]
    fn reads_what_is_inside() {
        let probe = read_probe("Input #0, matroska,webm, from 'x':\n  Duration: 01:02:03.50, start: 0.000000, bitrate: 1 kb/s\n  Stream #0:0(eng): Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x2160 [SAR 1:1 DAR 16:9], 23.98 fps, 23.98 tbr, 1k tbn (default)\n  Stream #0:1(eng): Audio: eac3, 48000 Hz, 5.1(side), fltp, 768 kb/s (default)\n  Stream #0:2(eng): Subtitle: subrip (default)\n      Metadata:\n        title           : English: full\n  Stream #0:3(eng): Subtitle: hdmv_pgs_subtitle\nAt least one output file must be specified").unwrap();
        assert_eq!(probe, Probe { length: Some(3723.5), fps: Some(23.98), width: Some(3840), height: Some(2160), rate: Some(1), plain: false, hdr: Some("smpte2084"), sounds: vec![Sound::Center], words: vec![true, false], names: vec![("eng".into(), "English: full".into()), ("eng".into(), String::new())] });
        let plain = |line: &str| read_probe(&format!("  Stream #0:0: Video: {line}, 1920x1080 [SAR 1:1 DAR 16:9], 24 fps")).unwrap().plain;
        assert!(plain("h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive)") && plain("h264 (Main), yuv420p"));
        assert!(!plain("h264 (High 10), yuv420p10le(tv, progressive)") && !plain("hevc (Main), yuv420p(tv)") && !plain("h264 (High), yuv420p(tv, bt709, top first)"));
        assert_eq!(read_probe("x: Invalid data found when processing input"), None);
    }
}
