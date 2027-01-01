//! Finds how far captions are off, from the sound and the cue times alone. No words are recognized:
//! speech and captions share the same rhythm of talking and silence, and it only fits in one place.
use std::f32::consts::PI;

/// Samples a second of the sound this works on.
pub const RATE: usize = 16000;
/// Length of one stretch of sound that is listened to.
pub const STRETCH: f64 = 45.0;
/// How far off captions may be, in seconds.
const REACH: f64 = 90.0;

const FFT: usize = 512;
const HOP: usize = 160;
/// One step of the speech curve, and of the rough search.
const FINE: f64 = HOP as f64 / RATE as f64;
const POOL: usize = 4;
const ROUGH: f64 = FINE * POOL as f64;

/// Captions made for a copy that runs at another frame rate drift away steadily.
const RATIOS: [f64; 7] = [
    1.0,
    25.0 / (24000.0 / 1001.0),
    (24000.0 / 1001.0) / 25.0,
    25.0 / 24.0,
    24.0 / 25.0,
    1001.0 / 1000.0,
    1000.0 / 1001.0,
];

/// Start and end in seconds.
pub type Cue = (f64, f64);

/// How speech-like each 10 ms of one stretch of the film sounds, from 0 to 1.
pub struct Heard {
    pub start: f64,
    speech: Vec<f32>,
}

#[derive(Debug, Clone, Copy)]
pub struct Match {
    /// A caption at `t` belongs at `t * ratio + shift`, in seconds.
    pub ratio: f64,
    pub shift: f64,
    /// 0 to 1. `sure` is the only thing to act on without asking.
    pub confidence: f64,
    pub sure: bool,
}

// ---- Sound to speech curve ----

fn fft(re: &mut [f32; FFT], im: &mut [f32; FFT], turns: &[(f32, f32)]) {
    let mut j = 0;
    for i in 1..FFT {
        let mut bit = FFT >> 1;
        while j & bit != 0 { j ^= bit; bit >>= 1; }
        j |= bit;
        if i < j { re.swap(i, j); im.swap(i, j); }
    }
    let mut size = 2;
    while size <= FFT {
        let (half, step) = (size / 2, FFT / size);
        for from in (0..FFT).step_by(size) {
            for k in 0..half {
                let (c, s) = turns[k * step];
                let (a, b) = (from + k, from + k + half);
                let (x, y) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c);
                re[b] = re[a] - x;
                im[b] = im[a] - y;
                re[a] += x;
                im[a] += y;
            }
        }
        size *= 2;
    }
}

fn power(samples: &[f32], window: &[f32], turns: &[(f32, f32)]) -> [f32; FFT] {
    let (mut re, mut im) = ([0f32; FFT], [0f32; FFT]);
    for i in 0..FFT { re[i] = samples[i] * window[i]; }
    fft(&mut re, &mut im, turns);
    for i in 0..FFT { re[i] = re[i] * re[i] + im[i] * im[i]; }
    re
}

/// `voice` is where talking sits (the center), `around` everything else, or empty when there is only one channel.
pub fn listen(start: f64, voice: &[f32], around: &[f32]) -> Heard {
    let window: Vec<f32> = (0..FFT).map(|i| 0.5 - 0.5 * (2.0 * PI * i as f32 / FFT as f32).cos()).collect();
    let turns: Vec<(f32, f32)> = (0..FFT / 2).map(|k| { let a = -2.0 * PI * k as f32 / FFT as f32; (a.cos(), a.sin()) }).collect();
    let bin = |hz: usize| hz * FFT / RATE;
    let count = voice.len().saturating_sub(FFT) / HOP;
    let (mut level, mut tone) = (Vec::with_capacity(count), Vec::with_capacity(count));
    for frame in 0..count {
        let at = frame * HOP;
        let mut spectrum = power(&voice[at..at + FFT], &window, &turns);
        if around.len() >= at + FFT {
            let other = power(&around[at..at + FFT], &window, &turns);
            // What is as loud at the sides as in the middle is music or effects.
            for i in 0..FFT { spectrum[i] = (spectrum[i] - other[i]).max(spectrum[i] * 0.02); }
        }
        let sum = |from: usize, to: usize| spectrum[bin(from)..bin(to)].iter().sum::<f32>();
        level.push(10.0 * (sum(250, 3800) + 1e-7).log10());
        // How strongly it repeats at the pitch of a voice (80 to 400 Hz).
        let (mut re, mut im) = ([0f32; FFT], [0f32; FFT]);
        for i in bin(90)..bin(1500) { re[i] = spectrum[i].sqrt(); re[FFT - i] = re[i]; }
        fft(&mut re, &mut im, &turns);
        let peak = (RATE / 400..RATE / 80).map(|lag| re[lag]).fold(0f32, f32::max);
        tone.push(if re[0] > 0.0 { peak / re[0] } else { 0.0 });
    }
    Heard { start, speech: speech_curve(&level, &tone) }
}

fn part(values: &mut [f32], share: f32) -> f32 {
    if values.is_empty() { return 0.0; }
    let at = ((values.len() - 1) as f32 * share) as usize;
    *values.select_nth_unstable_by(at, f32::total_cmp).1
}

fn smooth(values: &[f32], reach: usize) -> Vec<f32> {
    let mut sums = Vec::with_capacity(values.len() + 1);
    sums.push(0f64);
    for value in values { sums.push(sums[sums.len() - 1] + *value as f64); }
    (0..values.len()).map(|i| {
        let (from, to) = (i.saturating_sub(reach), (i + reach + 1).min(values.len()));
        ((sums[to] - sums[from]) / (to - from) as f64) as f32
    }).collect()
}

fn speech_curve(level: &[f32], tone: &[f32]) -> Vec<f32> {
    const BLOCK: usize = 50;
    const AROUND: usize = 800;
    // The background right here: talking always has gaps in it, so a low share of the loudness is the background.
    let floors: Vec<(f32, f32)> = (0..level.len()).step_by(BLOCK).map(|at| {
        let mut near = level[at.saturating_sub(AROUND)..(at + AROUND).min(level.len())].to_vec();
        let low = part(&mut near, 0.15).max(-45.0);
        let high = part(&mut near, 0.92);
        (low, (high - low).max(9.0))
    }).collect();
    let raw: Vec<f32> = level.iter().zip(tone).enumerate().map(|(i, (level, tone))| {
        let (low, span) = floors[i / BLOCK];
        let loud = ((level - low) / span).clamp(0.0, 1.2);
        let voiced = ((tone - 0.25) / 0.35).clamp(0.0, 1.0);
        loud * (0.45 + 0.55 * voiced)
    }).collect();
    // Syllables run into words: the short dips inside a sentence are still talking.
    smooth(&raw, 12)
}

// ---- Captions to the same kind of curve ----

fn curve(cues: &[Cue], ratio: f64, from: f64, step: f64, count: usize) -> Vec<f32> {
    let mut mask = vec![0f32; count];
    let first = cues.partition_point(|cue| cue.1 * ratio < from - 30.0);
    for (start, end) in &cues[first..] {
        let (start, end) = ((start * ratio - from) / step, (end * ratio - from) / step);
        if start >= count as f64 { break; }
        if end <= 0.0 { continue; }
        for i in start.max(0.0) as usize..(end.min(count as f64) as usize) {
            // Captions stay a little after the last word, so their ends count for less.
            let through = ((i as f64 - start) / (end - start)) as f32;
            mask[i] = mask[i].max(1.0 - 0.5 * through.clamp(0.0, 1.0));
        }
    }
    mask
}

struct Rough { start: f64, values: Vec<f32>, energy: f64 }

fn rough(heard: &Heard) -> Rough {
    let values: Vec<f32> = heard.speech.chunks_exact(POOL).map(|chunk| chunk.iter().sum::<f32>() / POOL as f32).collect();
    let mean = values.iter().sum::<f32>() / values.len().max(1) as f32;
    let values: Vec<f32> = values.iter().map(|value| value - mean).collect();
    let energy = values.iter().map(|value| (*value as f64).powi(2)).sum();
    Rough { start: heard.start, values, energy }
}

/// In lanes, so the processor does eight at once.
fn product(a: &[f32], b: &[f32]) -> f32 {
    let mut lanes = [0f32; 8];
    for (a, b) in a.chunks_exact(8).zip(b.chunks_exact(8)) {
        for i in 0..8 { lanes[i] += a[i] * b[i]; }
    }
    lanes.iter().sum()
}

/// For every shift: how speech and captions move together, and how much the captions move at all.
fn compare(sound: &Rough, cues: &[Cue], ratio: f64, reach: usize) -> Vec<(f64, f64)> {
    let count = sound.values.len();
    let mask = curve(cues, ratio, sound.start - reach as f64 * ROUGH, ROUGH, count + 2 * reach);
    let (mut sum, mut squares) = (0f64, 0f64);
    for value in &mask[..count] { sum += *value as f64; squares += (*value as f64).powi(2); }
    (0..=2 * reach).map(|lag| {
        if lag > 0 {
            let (gone, new) = (mask[lag - 1] as f64, mask[lag + count - 1] as f64);
            sum += new - gone;
            squares += new * new - gone * gone;
        }
        (product(&sound.values, &mask[lag..lag + count]) as f64, (squares - sum * sum / count as f64).max(0.0))
    }).collect()
}

fn pearson(together: f64, a: f64, b: f64) -> f64 {
    if a * b > 1e-9 { together / (a * b).sqrt() } else { 0.0 }
}

/// Where captions begin exactly: talking starts there and it was quiet before.
fn settle(heard: &[Heard], cues: &[Cue], ratio: f64, shift: f64) -> f64 {
    const AFTER: usize = 35;
    const BEFORE: usize = 30;
    let starts: Vec<f64> = cues.iter().enumerate()
        .filter(|(i, cue)| *i == 0 || cue.0 - cues[i - 1].1 > 0.35)
        .map(|(_, cue)| cue.0 * ratio + shift).collect();
    let steps = 120i32;
    let mut scores = vec![0f32; (2 * steps + 1) as usize];
    for stretch in heard {
        let mut sums = vec![0f32];
        for value in &stretch.speech { sums.push(sums[sums.len() - 1] + value); }
        for start in &starts {
            let at = ((start - stretch.start) / FINE).round();
            if at < (steps as usize + BEFORE) as f64 || at + (steps as usize + AFTER) as f64 >= stretch.speech.len() as f64 { continue; }
            for step in -steps..=steps {
                let at = (at as i32 + step) as usize;
                let rise = (sums[at + AFTER] - sums[at]) / AFTER as f32 - (sums[at] - sums[at - BEFORE]) / BEFORE as f32;
                scores[(step + steps) as usize] += rise.max(0.0);
            }
        }
    }
    // The rough answer is already close, so going far from it has to be worth it.
    let best = smooth(&scores, 3).iter().enumerate()
        .map(|(i, score)| { let away = (i as f32 - steps as f32) / steps as f32; (i, score * (1.0 - 0.3 * away * away)) })
        .fold((steps as usize, 0f32), |best, now| if now.1 > best.1 { now } else { best });
    shift + (best.0 as f64 - steps as f64) * FINE
}

pub fn find(heard: &[Heard], cues: &[Cue]) -> Option<Match> {
    let sounds: Vec<Rough> = heard.iter().filter(|stretch| stretch.speech.len() > 500).map(rough).collect();
    if sounds.is_empty() || cues.len() < 5 { return None; }
    let reach = (REACH / ROUGH) as usize;
    let energy: f64 = sounds.iter().map(|sound| sound.energy).sum();

    let mut best: Option<(f64, usize, f64, Vec<f64>, Vec<Vec<(f64, f64)>>)> = None;
    for ratio in RATIOS {
        let each: Vec<Vec<(f64, f64)>> = sounds.iter().map(|sound| compare(sound, cues, ratio, reach)).collect();
        let all: Vec<f64> = (0..=2 * reach).map(|lag| {
            let (together, moves) = each.iter().fold((0.0, 0.0), |sum, one| (sum.0 + one[lag].0, sum.1 + one[lag].1));
            pearson(together, energy, moves)
        }).collect();
        let (lag, fit) = all.iter().enumerate().fold((0, f64::MIN), |top, (lag, fit)| if *fit > top.1 { (lag, *fit) } else { top });
        // Another frame rate is the rarer explanation: it has to fit clearly better.
        if best.as_ref().is_none_or(|best| fit > best.2 + if best.0 == 1.0 { 0.03 } else { 0.0 }) {
            best = Some((ratio, lag, fit, all, each));
        }
    }
    let (ratio, lag, fit, all, each) = best?;

    // The best place next to this one. For captions of another film every place fits about equally badly.
    let away = (2.5 / ROUGH) as usize;
    let rival = all.iter().enumerate().filter(|(i, _)| i.abs_diff(lag) > away).map(|(_, fit)| *fit).fold(0.0, f64::max);
    let lead = fit - rival;

    // Each stretch on its own has to point at the same place.
    let near = (5.0 / ROUGH) as usize;
    let close = (0.8 / ROUGH) as usize;
    let (mut votes, mut weights) = (0.0, 0.0);
    for (sound, one) in sounds.iter().zip(&each) {
        let (from, to) = (lag.saturating_sub(near), (lag + near).min(2 * reach));
        let top = (from..=to).map(|i| (i, pearson(one[i].0, sound.energy, one[i].1))).fold((from, 0.0), |top, now| if now.1 > top.1 { now } else { top });
        let weight = one[lag].1.sqrt();
        weights += weight;
        if top.0.abs_diff(lag) <= close { votes += weight; }
    }
    let agree = if weights > 0.0 { votes / weights } else { 0.0 };

    let shift = settle(heard, cues, ratio, (reach as f64 - lag as f64) * ROUGH);
    let grade = |value: f64, none: f64, full: f64| ((value - none) / (full - none)).clamp(0.0, 1.0);
    // Luck fits a few stretches far more easily than many, and the more explanations are tried, the easier.
    let strength = lead * (sounds.len() as f64 / 4.0).sqrt() * if ratio == 1.0 { 1.0 } else { 0.85 };
    let confidence = grade(strength, 0.04, 0.36).min(grade(fit, 0.12, 0.32)).min(grade(agree, 0.35, 0.85));
    Some(Match { ratio, shift, confidence, sure: confidence >= 0.5 })
}

// ---- Where to listen ----

/// Picks stretches with a lively mix of talking and silence, spread over the whole film.
/// Each round adds new places between the ones from before.
pub fn places(cues: &[Cue], length: f64, round: usize, count: usize) -> Vec<f64> {
    let last = (length - STRETCH - 1.0).max(0.0);
    let (Some(first), Some(end)) = (cues.first(), cues.last()) else { return Vec::new() };
    let (from, to) = (first.0.min(last), end.1.min(length));
    let share = (to - from) / count as f64;
    (0..count).filter_map(|part| {
        // The part of the film this place comes from, cut again for each round.
        let start = from + share * part as f64 + share / 3.0 * round as f64;
        let starts = (0..).map(|step| start + step as f64 * 5.0).take_while(|at| *at < start + (share / 3.0 - STRETCH).max(1.0));
        starts.map(|at| at.min(last)).map(|at| {
            let inside: Vec<&Cue> = cues.iter().filter(|cue| cue.1 > at && cue.0 < at + STRETCH).collect();
            let talking: f64 = inside.iter().map(|cue| cue.1.min(at + STRETCH) - cue.0.max(at)).sum::<f64>() / STRETCH;
            let breaks = inside.windows(2).filter(|pair| pair[1].0 - pair[0].1 > 0.5).count() as f64;
            (at, breaks * (1.0 - (talking - 0.5).abs()).max(0.1))
        }).reduce(|best, now| if now.1 > best.1 { now } else { best }).map(|(at, _)| at)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Numbers that look random but are the same every time.
    fn dice(seed: &mut u32) -> f64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 17;
        *seed ^= *seed << 5;
        *seed as f64 / u32::MAX as f64
    }

    /// Sentences as start and end times.
    fn film(mut seed: u32, length: f64) -> Vec<Cue> {
        let (mut cues, mut at) = (Vec::new(), 5.0);
        while at < length {
            let end = at + 0.8 + 3.0 * dice(&mut seed);
            cues.push((at, end));
            at = end + 0.1 + 5.0 * dice(&mut seed) * dice(&mut seed);
        }
        cues
    }

    fn sound(talk: &[Cue], start: f64) -> Heard {
        let mut seed = 77;
        let voice: Vec<f32> = (0..(STRETCH * RATE as f64) as usize).map(|i| {
            let t = start + i as f64 / RATE as f64;
            let talking = talk.iter().any(|cue| t >= cue.0 && t < cue.1);
            let syllable = (0.5 - 0.5 * (t * 4.0 * 6.283).cos()) as f32;
            let buzz = (((t * 130.0).fract() - 0.5) * 0.3) as f32;
            (if talking { buzz * syllable } else { 0.0 }) + (dice(&mut seed) as f32 - 0.5) * 0.01
        }).collect();
        listen(start, &voice, &[])
    }

    fn solve(talk: &[Cue], cues: &[Cue]) -> Option<Match> {
        let heard: Vec<Heard> = places(cues, 1500.0, 0, 4).into_iter().map(|at| sound(talk, at)).collect();
        find(&heard, cues)
    }

    #[test]
    fn finds_a_shift() {
        let talk = film(5, 1500.0);
        for shift in [0.0, 1.8, -7.3, 40.0] {
            let cues: Vec<Cue> = talk.iter().map(|cue| (cue.0 - shift, cue.1 - shift)).collect();
            let found = solve(&talk, &cues).unwrap();
            assert!(found.sure && found.ratio == 1.0 && (found.shift - shift).abs() < 0.2, "{shift}: {found:?}");
        }
    }

    #[test]
    fn finds_another_frame_rate() {
        let talk = film(9, 1500.0);
        let ratio = RATIOS[1];
        let cues: Vec<Cue> = talk.iter().map(|cue| ((cue.0 - 2.0) / ratio, (cue.1 - 2.0) / ratio)).collect();
        let found = solve(&talk, &cues).unwrap();
        assert!(found.sure && found.ratio == ratio && (found.shift - 2.0).abs() < 0.4, "{found:?}");
    }

    #[test]
    fn is_not_sure_about_the_wrong_captions() {
        for seed in 20..26 {
            let found = solve(&film(5, 1500.0), &film(seed, 1500.0)).unwrap();
            assert!(!found.sure, "{found:?}");
        }
    }
}
