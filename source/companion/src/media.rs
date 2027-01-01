//! Frames, clips and caption timing, made with ffmpeg.
//! The addresses of videos are private: they are never written to a log, an error or a file.
pub mod ffmpeg;
mod files;
mod timing;

use axum::{
    body::{Body, Bytes},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use ffmpeg::Ffmpeg;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    convert::Infallible,
    future::Future,
    hash::{DefaultHasher, Hash, Hasher},
    sync::{Arc, Mutex},
};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    sync::{mpsc, Semaphore},
    task::{AbortHandle, JoinSet},
};

// How many ffmpeg may run at once, for each kind of work.
static FRAMES: Semaphore = Semaphore::const_new(2);
static CLIPS: Semaphore = Semaphore::const_new(1);
static LISTENING: Semaphore = Semaphore::const_new(2);

const LONGEST_CLIP: f64 = 600.0;

type Failure = (StatusCode, &'static str);

const NO_FFMPEG: Failure = (StatusCode::SERVICE_UNAVAILABLE, "ffmpeg is not installed on this PC");
const BAD_ADDRESS: Failure = (StatusCode::BAD_REQUEST, "This video has no web address");
const UNREADABLE: Failure = (StatusCode::BAD_GATEWAY, "The video could not be read");
const NOT_SAVED: Failure = (StatusCode::INTERNAL_SERVER_ERROR, "It could not be saved in your Videos folder");
const NO_SOUND: Failure = (StatusCode::UNPROCESSABLE_ENTITY, "This video has no sound to listen to");
const FEW_CAPTIONS: Failure = (StatusCode::UNPROCESSABLE_ENTITY, "There are too few captions to compare");
const BAD_CLIP: Failure = (StatusCode::BAD_REQUEST, "Clips can be up to 10 minutes long");
const NOT_FOUND: Failure = (StatusCode::NOT_FOUND, "That file is not there anymore");

pub fn routes() -> Router {
    Router::new()
        .route("/status", get(status))
        .route("/frame", post(frame))
        .route("/picture", post(picture))
        .route("/clip", post(clip))
        .route("/show", post(show))
        .route("/timing", post(timing))
}

async fn status() -> Json<Value> {
    Json(json!({ "ready": ffmpeg::find().await.is_some() }))
}

async fn tools(url: &str) -> Result<Ffmpeg, Failure> {
    if !ffmpeg::is_web_address(url) { return Err(BAD_ADDRESS); }
    ffmpeg::find().await.ok_or(NO_FFMPEG)
}

// ---- Frames ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FrameRequest { url: String, time_ms: f64, width: u32, #[serde(default)] exact: bool }

/// The last pictures, so going back over the timeline costs nothing.
static PICTURES: Mutex<VecDeque<(u64, Bytes)>> = Mutex::new(VecDeque::new());
const PICTURES_SIZE: usize = 16 << 20;

fn remember(key: u64, picture: &Bytes) {
    let mut pictures = PICTURES.lock().unwrap();
    pictures.push_back((key, picture.clone()));
    let mut size: usize = pictures.iter().map(|(_, picture)| picture.len()).sum();
    while size > PICTURES_SIZE {
        let Some((_, old)) = pictures.pop_front() else { break };
        size -= old.len();
    }
}

async fn frame(Json(ask): Json<FrameRequest>) -> Result<Response, Failure> {
    let width = ask.width.clamp(64, 1920);
    let mut hasher = DefaultHasher::new();
    (&ask.url, ask.time_ms as i64, width, ask.exact).hash(&mut hasher);
    let key = hasher.finish();
    let known = PICTURES.lock().unwrap().iter().find(|(known, _)| *known == key).map(|(_, picture)| picture.clone());
    let picture = match known {
        Some(picture) => picture,
        None => {
            let ffmpeg = tools(&ask.url).await?;
            let _turn = FRAMES.acquire().await;
            let probe = ffmpeg.probe(&ask.url).await.ok_or(UNREADABLE)?;
            let picture = Bytes::from(ffmpeg.frame(&ask.url, &probe, ask.time_ms / 1000.0, Some(width), ask.exact).await.ok_or(UNREADABLE)?);
            remember(key, &picture);
            picture
        }
    };
    Ok(([(header::CONTENT_TYPE, "image/jpeg"), (header::CACHE_CONTROL, "no-store")], picture).into_response())
}

// ---- Saving ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PictureRequest { url: String, title: String, time_ms: f64 }

async fn picture(Json(ask): Json<PictureRequest>) -> Result<Json<Value>, Failure> {
    let ffmpeg = tools(&ask.url).await?;
    let _turn = FRAMES.acquire().await;
    let probe = ffmpeg.probe(&ask.url).await.ok_or(UNREADABLE)?;
    let at = ask.time_ms / 1000.0;
    let picture = ffmpeg.frame(&ask.url, &probe, at, None, true).await.ok_or(UNREADABLE)?;
    let name = files::save(&files::name(&ask.title, at), "jpg", |path| std::fs::write(path, &picture)).map_err(|_| NOT_SAVED)?;
    Ok(Json(json!({ "name": name })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClipRequest { url: String, title: String, start_ms: f64, end_ms: f64, #[serde(default)] audio: usize }

/// Answers with one line of JSON at a time: how far it is, and at the end the name of the file.
async fn clip(Json(ask): Json<ClipRequest>) -> Result<Response, Failure> {
    let ffmpeg = tools(&ask.url).await?;
    let (start, length) = (ask.start_ms / 1000.0, (ask.end_ms - ask.start_ms) / 1000.0);
    if !(start >= 0.0 && (0.1..=LONGEST_CLIP).contains(&length)) { return Err(BAD_CLIP); }
    Ok(lines(move |tell| async move {
        let _turn = CLIPS.acquire().await;
        let probe = ffmpeg.probe(&ask.url).await.ok_or(UNREADABLE)?;
        // Only one clip is made at a time, so this name is free. Dropping it removes a half finished one.
        let part = files::Part::new().map_err(|_| NOT_SAVED)?;
        let mut child = ffmpeg.clip(&ask.url, &probe, sound_of(&probe, ask.audio), start, length, part.path()).map_err(|_| NO_FFMPEG)?;
        let mut progress = BufReader::new(child.stdout.take().ok_or(UNREADABLE)?).lines();
        while let Ok(Some(line)) = progress.next_line().await {
            if let Some(done) = line.strip_prefix("out_time_us=").and_then(|value| value.parse::<f64>().ok()) {
                let _ = tell.send(json!({ "progress": (done / 1e6 / length).clamp(0.0, 1.0) })).await;
            }
        }
        if !child.wait().await.is_ok_and(|status| status.success()) { return Err(UNREADABLE); }
        let name = files::save(&files::name(&ask.title, start), "mp4", |path| std::fs::rename(part.path(), path)).map_err(|_| NOT_SAVED)?;
        Ok(json!({ "name": name }))
    }))
}

/// The track that was asked for, or the first one when the file does not have so many.
fn sound_of(probe: &ffmpeg::Probe, asked: usize) -> usize {
    if asked < probe.sounds.len() { asked } else { 0 }
}

#[derive(Deserialize)]
struct ShowRequest { name: String }

async fn show(Json(ask): Json<ShowRequest>) -> Result<StatusCode, Failure> {
    let path = files::saved(&ask.name).ok_or(NOT_FOUND)?;
    files::show(&path).map_err(|_| NOT_FOUND)?;
    Ok(StatusCode::NO_CONTENT)
}

// ---- Caption timing ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TimingRequest {
    url: String,
    /// Start and end of each caption in milliseconds, before anything was moved.
    cues: Vec<(f64, f64)>,
    /// Which of its sound tracks they listen to, from 0.
    #[serde(default)]
    audio: usize,
}

const ROUNDS: usize = 3;
const PER_ROUND: usize = 4;

/// Listens to four short stretches, and to more only when that did not settle it.
async fn timing(Json(ask): Json<TimingRequest>) -> Result<Response, Failure> {
    let ffmpeg = tools(&ask.url).await?;
    let mut cues: Vec<timing::Cue> = ask.cues.iter().map(|(start, end)| (start / 1000.0, end / 1000.0)).filter(|(start, end)| end > start).collect();
    cues.sort_by(|a, b| a.0.total_cmp(&b.0));
    if cues.len() < 15 { return Err(FEW_CAPTIONS); }
    Ok(lines(move |tell| async move {
        let probe = ffmpeg.probe(&ask.url).await.ok_or(UNREADABLE)?;
        let audio = sound_of(&probe, ask.audio);
        let sound = *probe.sounds.get(audio).ok_or(NO_SOUND)?;
        let length = probe.length.unwrap_or(cues[cues.len() - 1].1);
        let (cues, mut heard, mut used) = (Arc::new(cues), Vec::new(), Vec::<f64>::new());
        let mut found = None;
        for round in 0..ROUNDS {
            let mut listening = JoinSet::new();
            for place in timing::places(&cues, length, round, PER_ROUND) {
                if used.iter().any(|other| (other - place).abs() < timing::STRETCH * 0.7) { continue; }
                used.push(place);
                let (ffmpeg, url) = (ffmpeg.clone(), ask.url.clone());
                listening.spawn(async move {
                    let _turn = LISTENING.acquire().await;
                    let (voice, around) = ffmpeg.sound(&url, audio, sound, place, timing::STRETCH).await?;
                    tokio::task::spawn_blocking(move || timing::listen(place, &voice, &around)).await.ok()
                });
            }
            let (all, mut done) = (listening.len(), 0);
            if all == 0 { break; }
            while let Some(result) = listening.join_next().await {
                done += 1;
                heard.extend(result.ok().flatten());
                let _ = tell.send(json!({ "round": round + 1, "done": done, "of": all })).await;
            }
            if heard.is_empty() { return Err(UNREADABLE); }
            let captions = cues.clone();
            (heard, found) = tokio::task::spawn_blocking(move || {
                let found = timing::find(&heard, &captions);
                (heard, found)
            }).await.map_err(|_| UNREADABLE)?;
            if found.is_some_and(|found| found.sure) { break; }
        }
        Ok(match found {
            Some(found) => json!({ "shiftMs": (found.shift * 1000.0).round(), "ratio": found.ratio, "confidence": found.confidence, "sure": found.sure }),
            None => json!({ "shiftMs": 0, "ratio": 1, "confidence": 0, "sure": false }),
        })
    }))
}

// ---- Answers that take a while ----

struct Work { lines: mpsc::Receiver<Value>, task: AbortHandle }

/// When the app stops waiting, the work and its ffmpeg end too.
impl Drop for Work {
    fn drop(&mut self) { self.task.abort(); }
}

fn lines<F, T>(work: F) -> Response
where
    F: FnOnce(mpsc::Sender<Value>) -> T,
    T: Future<Output = Result<Value, Failure>> + Send + 'static,
{
    let (tell, lines) = mpsc::channel(8);
    let result = work(tell.clone());
    let task = tokio::spawn(async move {
        let last = match result.await {
            Ok(value) => json!({ "result": value }),
            Err((_, message)) => json!({ "error": message }),
        };
        let _ = tell.send(last).await;
    });
    let work = Work { lines, task: task.abort_handle() };
    let stream = futures_util::stream::unfold(work, |mut work| async move {
        let line = work.lines.recv().await?;
        Some((Ok::<_, Infallible>(format!("{line}\n")), work))
    });
    ([(header::CONTENT_TYPE, "application/x-ndjson"), (header::CACHE_CONTROL, "no-store")], Body::from_stream(stream)).into_response()
}
