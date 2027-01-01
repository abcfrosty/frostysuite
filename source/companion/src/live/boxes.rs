//! Reads just enough of the mp4 that ffmpeg writes to know what is in it and which moments of the film a piece covers.
use std::ops::Range;

type Span = Range<usize>;

#[derive(Debug, Clone, PartialEq)]
pub struct Init {
    /// How the browser has to be told about it.
    pub mime: String,
    video: u32,
    scale: f64,
    /// How much later than it should every picture shows. See `settle`.
    late: i32,
}

fn number(data: &[u8], at: usize) -> Option<u32> { Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?)) }

fn long(data: &[u8], at: usize) -> Option<u64> { Some(u64::from_be_bytes(data.get(at..at + 8)?.try_into().ok()?)) }

/// The boxes inside one stretch: their name and where their content is.
fn inside(data: &[u8], span: Span) -> Vec<([u8; 4], Span)> {
    let (mut at, mut found) = (span.start, Vec::new());
    while let (Some(size), Some(name)) = (number(data, at), data.get(at + 4..at + 8)) {
        let end = at + size as usize;
        if size < 8 || end > span.end { break; }
        found.push((name.try_into().unwrap_or_default(), at + 8..end));
        at = end;
    }
    found
}

fn find(data: &[u8], span: Span, path: &[&[u8; 4]]) -> Option<Span> {
    path.iter().try_fold(span, |span, name| inside(data, span).into_iter().find(|(found, _)| found == *name).map(|(_, span)| span))
}

/// Films keep pictures in another order than they show them. ffmpeg makes room for that by writing all pictures a
/// little later, and says so in an "edit list". Chrome and Edge don't look at it in films that come in pieces, so the
/// picture was 83 ms behind the sound. Here it is taken out of the start, and `read_piece` takes it out of the pictures.
fn settle(data: &mut [u8], track: Span) -> i32 {
    let Some(list) = find(data, track, &[b"edts", b"elst"]) else { return 0 };
    let wide = data.get(list.start) == Some(&1);
    let size = if wide { 20 } else { 12 };
    for at in (list.start + 8..list.end).step_by(size) {
        let place = at + if wide { 12 } else { 4 };
        let Some(time) = number(data, place).map(|time| time as i32).filter(|time| *time > 0) else { continue };
        if place + 4 > list.end { break; }
        data[place..place + 4].fill(0);
        return time;
    }
    0
}

/// The start of the file, "ftyp" and "moov".
pub fn read_init(data: &mut [u8]) -> Option<Init> {
    let moov = find(data, 0..data.len(), &[b"moov"])?;
    let (mut video, mut sound, mut picture) = (None, false, None);
    for (_, track) in inside(data, moov).into_iter().filter(|(name, _)| name == b"trak") {
        let entries = find(data, track.clone(), &[b"mdia", b"minf", b"stbl", b"stsd"])?;
        let Some((name, entry)) = inside(data, entries.start + 8..entries.end).into_iter().next() else { continue };
        if &name == b"mp4a" { sound = true; }
        if &name != b"avc1" { continue; }
        let config = find(data, entry.start + 78..entry.end, &[b"avcC"])?;
        let [profile, limits, level] = data.get(config.start + 1..config.start + 4)?.try_into().ok()?;
        picture = Some(track.clone());
        // Version 1 of these two has longer dates before the number.
        let after_dates = |span: &Span| span.start + if data[span.start] == 1 { 20 } else { 12 };
        let (head, media) = (find(data, track.clone(), &[b"tkhd"])?, find(data, track, &[b"mdia", b"mdhd"])?);
        video = Some((number(data, after_dates(&head))?, number(data, after_dates(&media))?, format!("avc1.{profile:02X}{limits:02X}{level:02X}")));
    }
    let (video, scale, codec) = video?;
    if scale == 0 { return None; }
    let late = picture.map_or(0, |track| settle(data, track));
    let sound = if sound { ",mp4a.40.2" } else { "" };
    Some(Init { mime: format!("video/mp4; codecs=\"{codec}{sound}\""), video, scale: scale as f64, late })
}

/// From when to when one "moof" with its "mdat" shows a picture, in seconds of the film.
pub fn read_piece(init: &Init, data: &mut [u8]) -> Option<(f64, f64)> {
    let moof = find(data, 0..data.len(), &[b"moof"])?;
    let mut shown = None;
    for (_, track) in inside(data, moof).into_iter().filter(|(name, _)| name == b"traf") {
        let time = find(data, track.clone(), &[b"tfdt"])?;
        if data[time.start] == 1 && long(data, time.start + 4)? > 1 << 62 {
            // The sound begins a blink before the film does. There is no time before zero in this format.
            data[time.start + 4..time.start + 12].fill(0);
        }
        let head = find(data, track.clone(), &[b"tfhd"])?;
        if number(data, head.start + 4)? != init.video { continue; }
        let start = if data[time.start] == 1 { long(data, time.start + 4)? } else { number(data, time.start + 4)? as u64 };
        let flags = number(data, head.start)?;
        let usual = head.start + 8 + if flags & 1 != 0 { 8 } else { 0 } + if flags & 2 != 0 { 4 } else { 0 };
        let usual = if flags & 8 != 0 { number(data, usual)? as u64 } else { 0 };
        let (mut length, mut first) = (0u64, None);
        for (_, run) in inside(data, track).into_iter().filter(|(name, _)| name == b"trun") {
            let flags = number(data, run.start)?;
            let count = number(data, run.start + 4)? as usize;
            let list = run.start + 8 + if flags & 1 != 0 { 4 } else { 0 } + if flags & 4 != 0 { 4 } else { 0 };
            let has = |flag: u32| if flags & flag != 0 { 4 } else { 0 };
            let step = has(0x100) + has(0x200) + has(0x400) + has(0x800);
            if flags & 0x800 != 0 && init.late != 0 && list + count.checked_mul(step)? <= run.end {
                // These numbers may be negative from now on.
                data[run.start] = 1;
                for place in (0..count).map(|index| list + (index + 1) * step - 4) {
                    let time = number(data, place)? as i32;
                    data[place..place + 4].copy_from_slice(&time.wrapping_sub(init.late).to_be_bytes());
                }
            }
            if first.is_none() { first = Some(if flags & 0x800 != 0 { number(data, list + step - 4)? as i32 } else { 0 }); }
            length += if flags & 0x100 == 0 { usual * count as u64 } else {
                (0..count).try_fold(0u64, |sum, index| Some(sum + number(data, list + index * step)? as u64))?
            };
        }
        let start = start as f64 + first? as f64;
        shown = Some((start / init.scale, (start + length as f64) / init.scale));
    }
    shown
}

#[cfg(test)]
pub mod tests {
    use super::*;

    fn make(name: &[u8; 4], content: &[&[u8]]) -> Vec<u8> {
        let content = content.concat();
        [&(content.len() as u32 + 8).to_be_bytes()[..], name, &content].concat()
    }

    fn track(id: u32, scale: u32, entry: Vec<u8>) -> Vec<u8> {
        let table = make(b"stbl", &[&make(b"stsd", &[&[0; 8], &entry])]);
        make(b"trak", &[
            &make(b"tkhd", &[&[0; 12], &id.to_be_bytes()]),
            &make(b"mdia", &[&make(b"mdhd", &[&[0; 12], &scale.to_be_bytes()]), &make(b"minf", &[&table])]),
        ])
    }

    pub fn init() -> Vec<u8> {
        let picture = make(b"avc1", &[&[0; 78], &make(b"avcC", &[&[1, 0x64, 0, 0x28]])]);
        [make(b"ftyp", &[b"iso6"]), make(b"moov", &[&track(1, 1000, picture), &track(2, 48000, make(b"mp4a", &[&[0; 20]]))])].concat()
    }

    pub fn piece(start: u64, lengths: &[u32]) -> Vec<u8> {
        let mut run = [&0x100u32.to_be_bytes()[..], &(lengths.len() as u32).to_be_bytes()].concat();
        lengths.iter().for_each(|length| run.extend(length.to_be_bytes()));
        let sound = make(b"traf", &[&make(b"tfhd", &[&[0; 4], &2u32.to_be_bytes()]), &make(b"tfdt", &[&[1, 0, 0, 0], &(-1024i64).to_be_bytes()])]);
        let picture = make(b"traf", &[&make(b"tfhd", &[&[0; 4], &1u32.to_be_bytes()]), &make(b"tfdt", &[&[1, 0, 0, 0], &start.to_be_bytes()]), &make(b"trun", &[&run])]);
        [make(b"moof", &[&sound, &picture]), make(b"mdat", &[&[7; 9]])].concat()
    }

    #[test]
    fn knows_what_is_inside() {
        let init = read_init(&mut init()).unwrap();
        assert_eq!(init.mime, "video/mp4; codecs=\"avc1.640028,mp4a.40.2\"");
        let mut data = piece(50_000, &[1000, 500]);
        assert_eq!(read_piece(&init, &mut data), Some((50.0, 51.5)));
        assert!(!data.windows(8).any(|bytes| bytes == (-1024i64).to_be_bytes()));
    }

    #[test]
    fn pictures_show_when_the_sound_says_so() {
        let list = |time: u32| make(b"edts", &[&make(b"elst", &[&[0, 0, 0, 0, 0, 0, 0, 2], &[0, 0, 0, 20], &u32::MAX.to_be_bytes(), &[0, 1, 0, 0], &[0; 4], &time.to_be_bytes(), &[0, 1, 0, 0]])]);
        let picture = make(b"avc1", &[&[0; 78], &make(b"avcC", &[&[1, 0x64, 0, 0x28]])]);
        let mut track = track(1, 1000, picture);
        track.extend(list(83));
        let size = track.len() as u32;
        track[..4].copy_from_slice(&size.to_be_bytes());
        let mut start = make(b"moov", &[&track]);
        let init = read_init(&mut start).unwrap();
        assert_eq!(init.late, 83);
        assert_eq!(read_init(&mut start).unwrap().late, 0, "nobody takes it into account a second time");
        // Two pictures of 42 ms, the second one shows 42 ms before its place.
        let run = [&0x900u32.to_be_bytes()[..], &2u32.to_be_bytes(), &42u32.to_be_bytes(), &83u32.to_be_bytes(), &42u32.to_be_bytes(), &41u32.to_be_bytes()].concat();
        let mut piece = make(b"moof", &[&make(b"traf", &[&make(b"tfhd", &[&[0; 4], &1u32.to_be_bytes()]), &make(b"tfdt", &[&[1, 0, 0, 0], &20_000u64.to_be_bytes()]), &make(b"trun", &[&run])])]);
        assert_eq!(read_piece(&init, &mut piece), Some((20.0, 20.084)));
        assert!(piece.ends_with(&(-42i32).to_be_bytes()));
    }

    #[test]
    fn broken_data_is_no_reason_to_fall_over() {
        let (whole, known) = (init(), read_init(&mut init()).unwrap());
        for end in 0..whole.len() { let _ = read_init(&mut whole[..end].to_vec()); }
        let whole = piece(1, &[1, 2, 3]);
        for end in 0..whole.len() { let _ = read_piece(&known, &mut whole[..end].to_vec()); }
        let mut wild = whole.clone();
        for at in 0..wild.len() { wild[at] = 0xff; let _ = read_piece(&known, &mut wild); }
    }
}
