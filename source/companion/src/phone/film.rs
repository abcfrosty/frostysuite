//! The film for a phone, in even pieces of four seconds that can be asked for in any order.
//!
//! The phone has its own place in the film and its own stock of pieces, so a short hole in the Wi-Fi is not seen.
//! Each piece exists in up to three sizes and the player takes the one the Wi-Fi can carry. One ffmpeg for each
//! phone makes them one after the other, a little ahead of what was asked for, and waits when enough is there.
use crate::{live::{boxes, convert::{self, Quality, Way, Words}, feed::{cues, next_box}}, media::ffmpeg::{self, Ffmpeg, Probe}};
use axum::body::Bytes;
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, VecDeque},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::{sync::watch, task::JoinHandle, time::timeout};

/// Seconds in one piece.
const LENGTH: f64 = 4.0;
/// Pieces made ahead of the one that was asked for last.
const AHEAD: u64 = 6;
/// How far ahead it is quicker to wait than to start anew.
const SOON: u64 = 4;
const ROOM: usize = 96 << 20;
const MAX_FILMS: usize = 3;
/// Nobody asked for so long: paused or gone. The next question starts it again.
const QUIET: Duration = Duration::from_secs(90);
const PATIENCE: Duration = Duration::from_secs(45);
const MAX_TRIES: u32 = 6;
/// Some films carry captions in forty languages.
const MAX_WORDS: usize = 48;

#[derive(Default)]
pub struct Films { open: Mutex<VecDeque<Arc<Film>>> }

struct Maker { id: u64, quality: Quality, next: u64, asked: u64, ended: bool, task: Option<JoinHandle<()>> }

impl Drop for Maker { fn drop(&mut self) { if let Some(task) = &self.task { task.abort(); } } }

struct Piece { quality: Quality, number: u64, data: Bytes }

#[derive(Default)]
struct State {
    maker: Option<Maker>,
    last_id: u64,
    pieces: VecDeque<Piece>,
    starts: HashMap<&'static str, Bytes>,
    way: usize,
    /// Tries in a row that brought nothing.
    failed: u32,
    /// The first piece that does not exist any more.
    over: Option<u64>,
    heard: Option<Instant>,
    /// Start, end and text of the captions inside the film, each under its number there.
    words: BTreeMap<usize, BTreeSet<(u64, u64, String)>>,
    /// The pieces whose captions are all there.
    told: BTreeSet<u64>,
}

/// The files one ffmpeg writes the captions into. They are gone with it.
struct Notes { folder: PathBuf, files: Vec<(usize, PathBuf)>, read: Vec<(u64, Vec<u8>)> }

impl Notes {
    fn new(numbers: impl Iterator<Item = usize>) -> Option<Self> {
        static LAST: AtomicU64 = AtomicU64::new(0);
        let folder = std::env::temp_dir().join(format!("frosty-captions-{}-{}", std::process::id(), LAST.fetch_add(1, Ordering::Relaxed)));
        let files: Vec<_> = numbers.map(|number| (number, folder.join(format!("{number}.vtt")))).collect();
        if files.is_empty() { return None; }
        std::fs::create_dir_all(&folder).ok()?;
        Some(Self { folder, read: vec![(0, Vec::new()); files.len()], files })
    }

    /// What has been written since the last time.
    fn news(&mut self) -> Vec<(usize, (u64, u64, String))> {
        let mut found = Vec::new();
        for ((number, file), (place, rest)) in self.files.iter().zip(&mut self.read) {
            let Ok(mut file) = std::fs::File::open(file) else { continue };
            if file.seek(SeekFrom::Start(*place)).is_err() { continue; }
            *place += file.read_to_end(rest).unwrap_or(0) as u64;
            found.extend(cues(rest).into_iter().map(|(start, end, text)| (*number, (start.max(0.0) as u64, end.max(0.0) as u64, text))));
        }
        found
    }
}

impl Drop for Notes {
    // ffmpeg may need a moment longer to let go of them.
    fn drop(&mut self) {
        let folder = std::mem::take(&mut self.folder);
        std::thread::spawn(move || for _ in 0..40 { if std::fs::remove_dir_all(&folder).is_ok() || !folder.exists() { return; } std::thread::sleep(Duration::from_millis(250)); });
    }
}

/// Captions left behind by a PC that was turned off in the middle of a film.
pub fn sweep() { sweep_in(&std::env::temp_dir()); }

fn sweep_in(folder: &Path) {
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let old = entry.metadata().and_then(|about| about.modified()).is_ok_and(|time| time.elapsed().is_ok_and(|age| age > Duration::from_secs(24 * 3600)));
        if old && entry.file_name().to_string_lossy().starts_with("frosty-captions-") { let _ = std::fs::remove_dir_all(entry.path()); }
    }
}

pub struct Film { id: String, url: String, tool: Ffmpeg, probe: Arc<Probe>, ways: Vec<Way>, state: Mutex<State>, news: watch::Sender<u64> }

const SIZES: [(Quality, &str); 3] = [(Quality::Best, "best"), (Quality::Medium, "medium"), (Quality::Small, "small")];

fn name(quality: Quality) -> &'static str { SIZES.iter().find(|(known, _)| *known == quality).map_or("best", |(_, name)| name) }

pub fn quality(text: &str) -> Option<Quality> { SIZES.iter().find(|(_, name)| *name == text).map(|(quality, _)| *quality) }

async fn look(url: &str) -> Result<(Ffmpeg, Arc<Probe>), &'static str> {
    let tool = ffmpeg::find().await.ok_or("ffmpeg is missing on the PC.")?;
    let probe = tool.probe(url).await.ok_or("The PC can't read this film.")?;
    Ok((tool, probe))
}

impl Films {
    fn lock(&self) -> MutexGuard<'_, VecDeque<Arc<Film>>> { self.open.lock().unwrap_or_else(|error| error.into_inner()) }

    pub fn clear(&self) { for film in self.lock().drain(..) { film.end(); } }

    pub fn get(&self, id: &str) -> Option<Arc<Film>> { self.lock().iter().find(|film| film.id == id).cloned() }

    /// What is inside, in the words Stremio's server uses. The format has a name of its own, because the phone
    /// can't get the file itself: it always plays the pieces.
    pub async fn probe(&self, url: &str) -> Result<Value, &'static str> {
        let (_, probe) = look(url).await?;
        let mut streams = vec![json!({ "id": 0, "index": 0, "track": "video", "codec": if probe.plain { "h264" } else { "other" }, "width": probe.width, "height": probe.height, "frameRate": probe.fps, "isHdr": probe.hdr.is_some() })];
        streams.extend((1..=probe.sounds.len()).map(|index| json!({ "id": index, "index": index, "track": "audio", "codec": "aac", "channels": 2 })));
        Ok(json!({ "format": { "name": "pieces", "duration": probe.length }, "streams": streams }))
    }

    pub async fn master(&self, id: &str, url: &str) -> Result<String, &'static str> {
        let (tool, probe) = look(url).await?;
        let (Some(height), Some(width), Some(_)) = (probe.height, probe.width, probe.length) else { return Err("The PC can't read this film.") };
        let ways = convert::ways(&tool, &probe, Quality::Best, true).await;
        let most = if ways.first() == Some(&Way::Processor) { 720 } else { 1080 };
        let mut text = String::from("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n");
        let words = texts(&probe);
        text += &words.iter().map(|(number, language, name)| {
            let language = if language.is_empty() { String::new() } else { format!(",LANGUAGE=\"{language}\"") };
            format!("#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"words\",NAME=\"{name}\"{language},DEFAULT=NO,AUTOSELECT=NO,FORCED=NO,URI=\"/film/{id}/words-{number}/list.m3u8\"\n")
        }).collect::<String>();
        let words = if words.is_empty() { "" } else { ",SUBTITLES=\"words\"" };
        for (index, (quality, name)) in SIZES.into_iter().enumerate() {
            let (size, rate, _) = quality.limits();
            // The best one the PC can make, and smaller ones only when they are smaller.
            if size > most || index > 0 && size < most && height <= size { continue; }
            let size = size.min(height) & !1;
            let wide = (width as f64 * size as f64 / height as f64 / 2.0).round() as u32 * 2;
            let sound = if probe.sounds.is_empty() { "" } else { ",mp4a.40.2" };
            text += &format!("#EXT-X-STREAM-INF:BANDWIDTH={},AVERAGE-BANDWIDTH={},RESOLUTION={wide}x{size},CODECS=\"avc1.640028{sound}\"{words}\n/film/{id}/{name}/list.m3u8\n", (rate * 3 / 2 + 160) * 1000, (rate + 160) * 1000);
        }
        // The player asks twice. The film that is open already stays, with what it has made.
        if self.get(id).is_some_and(|film| film.url == url) { return Ok(text); }
        let film = Arc::new(Film { id: id.into(), url: url.into(), tool, probe, ways, state: Mutex::default(), news: watch::channel(0).0 });
        let mut open = self.lock();
        open.retain(|film| { let other = film.id != id; if !other { film.end(); } other });
        if open.len() >= MAX_FILMS { if let Some(oldest) = open.pop_front() { oldest.end(); } }
        open.push_back(film);
        Ok(text)
    }
}

impl Film {
    fn lock(&self) -> MutexGuard<'_, State> { self.state.lock().unwrap_or_else(|error| error.into_inner()) }

    /// The one at work holds its film, so letting go of the film alone would leave ffmpeg running.
    fn end(&self) { self.lock().maker = None; }

    fn length(&self) -> f64 { self.probe.length.unwrap_or(0.0) }

    fn count(&self) -> u64 { (self.length() / LENGTH).ceil().max(1.0) as u64 }

    pub fn list(&self) -> String {
        let mut text = format!("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:{LENGTH}\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-MAP:URI=\"init.mp4\"\n");
        for number in 0..self.count() {
            text += &format!("#EXTINF:{:.3},\n{number}.m4s\n", (self.length() - number as f64 * LENGTH).clamp(0.1, LENGTH));
        }
        text + "#EXT-X-ENDLIST\n"
    }

    pub fn words_list(&self, number: usize) -> Option<String> {
        if self.probe.words.get(number) != Some(&true) { return None; }
        Some(self.list().replace("#EXT-X-MAP:URI=\"init.mp4\"\n", "").replace(".m4s\n", ".vtt\n"))
    }

    /// The captions of one piece. They are there when the picture after it is, because ffmpeg meets them on its way.
    pub async fn words(self: &Arc<Self>, words: usize, number: u64) -> Result<String, &'static str> {
        if number >= self.count() { return Err("There is no such piece."); }
        let mut news = self.news.subscribe();
        let end = tokio::time::Instant::now() + PATIENCE;
        loop {
            news.borrow_and_update();
            {
                let mut state = self.lock();
                if state.told.contains(&number) || state.over.is_some_and(|over| number >= over) { return Ok(state.sheet(words, number)); }
                // The picture leads. Without it nothing is made, so a phone that only asks for words can't pull ffmpeg around.
                if let Some(maker) = state.maker.as_mut().filter(|maker| number >= maker.asked && number <= maker.next + SOON) { maker.asked = number; self.tell(); news.borrow_and_update(); }
            }
            if timeout(end.saturating_duration_since(tokio::time::Instant::now()), news.changed()).await.is_err() { return Err("The PC was too slow."); }
        }
    }

    /// The start of the file is the same wherever the making began.
    pub async fn start(self: &Arc<Self>, quality: Quality) -> Result<Bytes, &'static str> {
        self.wait(quality, None, |state| state.starts.get(name(quality)).cloned()).await
    }

    pub async fn piece(self: &Arc<Self>, quality: Quality, number: u64) -> Result<Bytes, &'static str> {
        if number >= self.count() { return Err("There is no such piece."); }
        self.wait(quality, Some(number), |state| {
            if state.over.is_some_and(|over| number >= over) {
                // The sound often goes on a little after the last picture. An empty box ends it cleanly.
                return Some(Bytes::from_static(b"\0\0\0\x08free"));
            }
            state.pieces.iter().find(|piece| piece.quality == quality && piece.number == number).map(|piece| piece.data.clone())
        }).await
    }

    async fn wait(self: &Arc<Self>, quality: Quality, number: Option<u64>, find: impl Fn(&State) -> Option<Bytes>) -> Result<Bytes, &'static str> {
        let mut news = self.news.subscribe();
        let end = tokio::time::Instant::now() + PATIENCE;
        loop {
            news.borrow_and_update();
            {
                let mut state = self.lock();
                state.heard = Some(Instant::now());
                if let (Some(number), Some(maker)) = (number, &mut state.maker) {
                    if maker.quality == quality && number <= maker.next + SOON { maker.asked = maker.asked.max(number); self.tell(); }
                }
                if let Some(data) = find(&state) { return Ok(data); }
                if state.failed >= MAX_TRIES { state.failed = 0; return Err("The PC can't read this film right now."); }
                let busy = state.maker.as_ref().is_some_and(|maker| !maker.ended && maker.quality == quality && number.is_none_or(|number| number >= maker.next && number <= maker.next + SOON));
                // Without a number only the start of the file is missing. Most likely the place is the one from before.
                if !busy { self.make(&mut state, quality, number); }
            }
            if timeout(end.saturating_duration_since(tokio::time::Instant::now()), news.changed()).await.is_err() { return Err("The PC was too slow."); }
        }
    }

    fn tell(&self) { self.news.send_modify(|news| *news += 1); }

    fn make(self: &Arc<Self>, state: &mut State, quality: Quality, number: Option<u64>) {
        let first = number.unwrap_or_else(|| state.maker.as_ref().map_or(0, |maker| maker.asked));
        state.last_id += 1;
        let id = state.last_id;
        // The one before ends here, together with its ffmpeg.
        state.maker = None;
        let (way, pause) = (state.way, Duration::from_millis(if state.failed > 0 { 200 << state.failed } else { 0 }));
        // Weak, so a film nobody has open any more also ends its work.
        let film = Arc::downgrade(self);
        let task = tokio::spawn(async move {
            tokio::time::sleep(pause).await;
            let Some(film) = film.upgrade() else { return };
            let good = film.work(id, quality, first, way).await;
            let mut state = film.lock();
            if !good { state.failed += 1; }
            if let Some(maker) = state.maker.as_mut().filter(|maker| maker.id == id) { maker.ended = true; }
            drop(state);
            film.tell();
        });
        state.maker = Some(Maker { id, quality, next: first, asked: first, ended: false, task: Some(task) });
    }

    /// True when it did something useful.
    async fn work(&self, id: u64, quality: Quality, first: u64, way: usize) -> bool {
        let Some(&kind) = self.ways.get(way) else { self.lock().way = 0; return false };
        let moments: Vec<String> = (first + 1..self.count()).map(|number| format!("{:.2}", number as f64 * LENGTH - 0.01)).collect();
        // Without any moment ffmpeg needs at least one, and this one never comes.
        let moments = if moments.is_empty() { format!("{:.2}", self.length() + 100.0) } else { moments.join(",") };
        let mut notes = Notes::new(texts(&self.probe).into_iter().map(|(number, ..)| number));
        let Ok(mut child) = convert::start(&self.tool, &self.url, &self.probe, 0, first as f64 * LENGTH, kind, quality, Some(&moments), notes.as_ref().map_or(Words::None, |notes| Words::Files(&notes.files))) else { return false };
        let Some(mut out) = child.stdout.take() else { return false };
        let mut news = self.news.subscribe();
        let (mut start, mut known, mut moof, mut made) = (Vec::new(), None, Vec::new(), first);
        while let Some((kind, mut data)) = next_box(&mut out).await {
            match &kind {
                b"ftyp" => start = data,
                b"moov" => {
                    start.append(&mut data);
                    known = boxes::read_init(&mut start);
                    if known.is_none() { break; }
                    self.lock().starts.insert(name(quality), std::mem::take(&mut start).into());
                    self.tell();
                }
                b"moof" => moof = data,
                b"mdat" => {
                    let mut piece = std::mem::take(&mut moof);
                    let Some((begin, _)) = known.as_ref().and_then(|init| boxes::read_piece(init, &mut piece)) else { continue };
                    piece.append(&mut data);
                    let number = ((begin / LENGTH).round().max(0.0) as u64).max(first);
                    let heard = notes.as_mut().map(Notes::news).unwrap_or_default();
                    {
                        let mut state = self.lock();
                        if state.maker.as_ref().is_none_or(|maker| maker.id != id) { return true; }
                        state.failed = 0;
                        state.hear(heard, first..number);
                        // A hole in the film: whoever waits for a piece inside it gets the one after it.
                        for number in made..number { state.add(quality, number, Bytes::from_static(b"\0\0\0\x08free")); }
                        state.add(quality, number, piece.into());
                        made = number + 1;
                        if let Some(maker) = &mut state.maker { maker.next = made; }
                    }
                    self.tell();
                    // Not reading on is what makes ffmpeg wait.
                    loop {
                        news.borrow_and_update();
                        {
                            let state = self.lock();
                            let Some(maker) = state.maker.as_ref().filter(|maker| maker.id == id) else { return true };
                            if maker.next <= maker.asked + AHEAD { break; }
                            if state.heard.is_some_and(|heard| heard.elapsed() > QUIET) { return true; }
                        }
                        let _ = timeout(Duration::from_secs(10), news.changed()).await;
                    }
                }
                _ => {}
            }
        }
        drop(out);
        let good = matches!(timeout(Duration::from_secs(5), child.wait()).await, Ok(Ok(status)) if status.success());
        let heard = notes.as_mut().map(Notes::news).unwrap_or_default();
        let mut state = self.lock();
        state.hear(heard, first..made);
        if made == first && first + 1 < self.count() {
            // This way brought nothing at all. The next one gets its turn, unless an earlier film piece worked.
            if state.pieces.is_empty() { state.way += 1; }
            return false;
        }
        // A connection that ends too early looks like the end of the film.
        if good && made as f64 * LENGTH > self.length() - 12.0 { state.over = Some(made); return true; }
        made > first
    }
}

/// The captions inside that are text: their number in the film, language and a name nobody else has.
fn texts(probe: &Probe) -> Vec<(usize, String, String)> {
    let mut found: Vec<(usize, String, String)> = Vec::new();
    for (number, _) in probe.words.iter().enumerate().filter(|(_, text)| **text).take(MAX_WORDS) {
        let (language, title) = probe.names.get(number).cloned().unwrap_or_default();
        let clean = |text: String| text.chars().filter(|letter| !letter.is_control() && *letter != '"').take(80).collect::<String>().trim().to_string();
        let (language, title) = (clean(language), clean(title));
        let name = if title.is_empty() { if language.is_empty() { format!("Captions {}", number + 1) } else { language.clone() } } else { title };
        let name = if found.iter().any(|(.., known)| *known == name) { format!("{name} ({})", number + 1) } else { name };
        found.push((number, language, name));
    }
    found
}

impl State {
    fn hear(&mut self, heard: Vec<(usize, (u64, u64, String))>, whole: std::ops::Range<u64>) {
        for (number, cue) in heard { self.words.entry(number).or_default().insert(cue); }
        self.told.extend(whole);
    }

    /// One that goes on into the next piece stands in both. The player knows it by its times.
    fn sheet(&self, words: usize, number: u64) -> String {
        let (from, to) = (number * LENGTH as u64 * 1000, (number + 1) * LENGTH as u64 * 1000);
        let time = |at: u64| format!("{:02}:{:02}:{:02}.{:03}", at / 3_600_000, at / 60_000 % 60, at / 1000 % 60, at % 1000);
        let mut text = String::from("WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n");
        for (start, end, cue) in self.words.get(&words).into_iter().flatten().filter(|(start, end, _)| *start < to && *end > from) { text += &format!("\n{} --> {}\n{cue}\n", time(*start), time(*end)); }
        text
    }

    fn add(&mut self, quality: Quality, number: u64, data: Bytes) {
        self.pieces.retain(|piece| piece.quality != quality || piece.number != number);
        self.pieces.push_back(Piece { quality, number, data });
        while self.pieces.iter().map(|piece| piece.data.len()).sum::<usize>() > ROOM { self.pieces.pop_front(); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn captions_know_their_piece() {
        let mut state = State::default();
        state.hear(vec![(2, (3_500, 4_500, "Hello.".into())), (2, (3_500, 4_500, "Hello.".into())), (2, (8_000, 9_000, "Later".into()))], 0..2);
        assert!(state.told.contains(&1) && !state.told.contains(&2));
        for number in [0, 1] { assert_eq!(state.sheet(2, number).matches("00:00:03.500 --> 00:00:04.500\nHello.").count(), 1); }
        assert!(!state.sheet(2, 1).contains("Later") && state.sheet(2, 2).contains("Later") && !state.sheet(0, 0).contains("-->"));
    }

    #[test]
    fn captions_have_names() {
        let probe = Probe { length: None, fps: None, width: None, height: None, rate: None, plain: true, hdr: None, sounds: vec![], words: vec![true, false, true, true, true],
            names: vec![("eng".into(), String::new()), ("eng".into(), "Signs".into()), ("eng".into(), "Full \"x\"\n".into()), ("eng".into(), String::new()), Default::default()] };
        let names: Vec<_> = texts(&probe).into_iter().map(|(number, _, name)| (number, name)).collect();
        assert_eq!(names, [(0, "eng".into()), (2, "Full x".into()), (3, "eng (4)".into()), (4, "Captions 5".into())]);
    }
}
