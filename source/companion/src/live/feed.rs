//! Keeps the stretch of the film around the host's position ready, in memory only. One task per open door
//! does all of it, so there is never more than one ffmpeg, and none while nobody watches.
use super::{boxes, convert::{self, Quality, Way}, Shared};
use crate::media::ffmpeg::{self, Ffmpeg};
use axum::body::Bytes;
use std::{collections::VecDeque, future::pending, time::Duration};
use tokio::{io::{AsyncRead, AsyncReadExt}, time::{sleep, timeout}};

/// Seconds of film made ahead of whoever is furthest behind, and kept behind them.
const AHEAD: f64 = 30.0;
const BEHIND: f64 = 15.0;
/// Whatever the film, not more than this is kept ahead.
const ROOM: usize = 96 << 20;
/// One piece larger than this means the film can't be handed on in pieces.
const LARGEST: usize = 64 << 20;
const SHORTEST: f64 = 2.0;
/// Some formats land behind the asked moment. Then it starts this much earlier.
const EARLIER: f64 = 12.0;

pub struct Piece { pub number: u64, pub start: f64, pub end: f64, pub data: Bytes }

/// What one ffmpeg made.
pub struct Run {
    pub id: u64,
    /// Runs of the same film and sound have the same number. What a guest has loaded of one goes on in the next.
    pub film: u64,
    pub mime: String,
    pub init: Bytes,
    pub pieces: VecDeque<Piece>,
    /// The film is made to its end.
    pub done: bool,
    pub way: &'static str,
}

impl Run {
    pub fn end(&self) -> Option<f64> { self.pieces.back().map(|piece| piece.end) }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Source { pub url: String, pub audio: usize, pub quality: Quality }

/// Why a turn ended.
enum End {
    /// Watched no more, or something else, or somewhere else.
    Moved,
    /// This way brought nothing.
    Useless,
    /// It began after the asked moment.
    TooLate,
    /// Too slow for the film.
    Slow,
    /// The connection to the film broke.
    Broken,
    /// Nothing can be done about this film.
    Hopeless(&'static str),
}

pub(super) async fn feed(live: Shared) {
    let mut changes = live.changes();
    let mut known: Option<Source> = None;
    let (mut way, mut earlier, mut breaks, mut film) = (0, 0.0, 0, 0);
    loop {
        changes.borrow_and_update();
        let Some((source, at)) = live.wanted() else {
            live.clear(None);
            if changes.changed().await.is_err() { return; }
            continue;
        };
        if known.as_ref().is_none_or(|known| (&known.url, known.audio) != (&source.url, source.audio)) { film += 1; }
        if known.as_ref() != Some(&source) { (way, earlier, breaks) = (0, 0.0, 0); known = Some(source.clone()); }
        live.clear(None);
        // Dropping the work also ends its ffmpeg, before the next one can start.
        let end = tokio::select! {
            end = work(&live, &source, film, at, way, earlier) => end,
            slow = moved(&live, &source, at) => if slow { End::Slow } else { End::Moved },
        };
        match end {
            End::Moved => {}
            End::Useless => way += 1,
            End::TooLate => earlier = EARLIER,
            // Handing on can only be slow because the connection is, and another way won't help that.
            End::Slow => if live.last_way() != Some("copy") { way += 1 },
            End::Broken if breaks < 5 => {
                breaks += 1;
                sleep(Duration::from_millis(500 << breaks)).await;
            }
            End::Broken => { breaks = 0; rest(&live, &source, "lost").await }
            End::Hopeless(why) => { way = 0; rest(&live, &source, why).await }
        }
    }
}

/// Says what is wrong, and tries again after a while or when something else plays.
async fn rest(live: &Shared, source: &Source, why: &'static str) {
    live.clear(Some(why));
    let _ = timeout(Duration::from_secs(30), moved(live, source, f64::NAN)).await;
}

/// Waits until what is being made is not what is needed anymore. True when it just could not keep up.
/// Without a moment (`from` is not a number) only a change of the film counts.
async fn moved(live: &Shared, source: &Source, from: f64) -> bool {
    let mut changes = live.changes();
    let jumps = live.jumps();
    loop {
        changes.borrow_and_update();
        let Some((now, at)) = live.wanted() else { return false };
        if now != *source { return false; }
        if !from.is_nan() && !live.reaches(from, at) { return live.jumps() == jumps; }
        tokio::select! { _ = changes.changed() => {}, _ = sleep(Duration::from_millis(500)) => {} }
    }
}

async fn work(live: &Shared, source: &Source, film: u64, at: f64, way: usize, earlier: f64) -> End {
    if !ffmpeg::is_web_address(&source.url) { return End::Hopeless("address"); }
    let Some(tool): Option<Ffmpeg> = ffmpeg::find().await else { return End::Hopeless("ffmpeg") };
    let Some(probe) = tool.probe(&source.url).await else { return End::Hopeless("unreadable") };
    if probe.height.is_none() { return End::Hopeless("unreadable"); }
    let ways = convert::ways(&tool, &probe, source.quality, false).await;
    let Some(&way) = ways.get(way) else { return End::Hopeless("unreadable") };
    let sound = if source.audio < probe.sounds.len() { source.audio } else { 0 };
    // At the very end there is nothing left to start from.
    let from = (at - earlier).min(probe.length.unwrap_or(f64::MAX) - 3.0).max(0.0);
    let Ok(mut child) = convert::start(&tool, &source.url, &probe, sound, from, way, source.quality, None) else { return End::Useless };
    let Some(mut out) = child.stdout.take() else { return End::Useless };
    let mut began = false;
    let read = read(live, film, &mut out, way, from, earlier > 0.0, &mut began).await;
    drop(out);
    let good = matches!(timeout(Duration::from_secs(5), child.wait()).await, Ok(Ok(status)) if status.success());
    match read {
        Err(end) => return end,
        Ok(()) if !began => return End::Useless,
        Ok(()) => {}
    }
    // A connection that ends too early looks like the end of the film.
    let reached = live.end().unwrap_or(0.0);
    if !good || probe.length.is_some_and(|length| reached < length - 10.0) {
        // What is there can still be watched first.
        while live.wanted().is_some_and(|(_, at)| at < reached - 5.0) { sleep(Duration::from_millis(500)).await; }
        return End::Broken;
    }
    live.finish();
    pending().await
}

/// One box as it comes. Nothing at the end of the stream.
pub async fn next_box(out: &mut (impl AsyncRead + Unpin)) -> Option<([u8; 4], Vec<u8>)> {
    let mut head = [0u8; 8];
    out.read_exact(&mut head).await.ok()?;
    let size = u32::from_be_bytes(head[..4].try_into().ok()?) as usize;
    if !(8..=LARGEST).contains(&size) { return None; }
    let mut data = vec![0u8; size];
    data[..8].copy_from_slice(&head);
    out.read_exact(&mut data[8..]).await.ok()?;
    Some((head[4..].try_into().ok()?, data))
}

async fn read(live: &Shared, film: u64, out: &mut (impl AsyncRead + Unpin), way: Way, from: f64, retried: bool, began: &mut bool) -> Result<(), End> {
    let (mut start, mut known) = (Vec::new(), None);
    let mut open: Option<(f64, f64, Vec<u8>)> = None;
    let mut moof = Vec::new();
    while let Some((name, data)) = next_box(out).await {
        match &name {
            b"ftyp" => start = data,
            b"moov" => {
                start.extend(data);
                let init = boxes::read_init(&mut start).ok_or(End::Useless)?;
                live.begin(film, init.mime.clone(), std::mem::take(&mut start).into(), way.name());
                known = Some(init);
            }
            b"moof" => moof = data,
            b"mdat" => {
                let mut piece = std::mem::take(&mut moof);
                let Some((start, end)) = known.as_ref().and_then(|init| boxes::read_piece(init, &mut piece)) else { continue };
                piece.extend(data);
                if !*began && !retried && start > from + 1.0 { return Err(End::TooLate); }
                let whole = match open.take() {
                    None => (start, end, piece),
                    Some((first, _, mut before)) => { before.extend(piece); (first, end, before) }
                };
                // The first one goes out right away, very short ones after that are put together.
                if *began && whole.1 - whole.0 < SHORTEST { open = Some(whole); continue; }
                *began = true;
                live.add(whole.0, whole.1, whole.2.into());
                // Not reading on is what makes ffmpeg wait.
                while let Some(pause) = live.ahead_enough(AHEAD, BEHIND, ROOM) { sleep(pause).await; }
            }
            _ => {}
        }
    }
    if let Some((start, end, piece)) = open { live.add(start, end, piece.into()); }
    Ok(())
}
