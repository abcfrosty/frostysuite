//! Everything that comes in from the network passes through here: the code check and the few things that may be asked.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, hint::black_box, net::IpAddr, time::{Duration, Instant}};

// No i, l, o or u, so nobody mixes them up while typing. 32 letters, 5 bits each.
const LETTERS: &[u8; 32] = b"0123456789abcdefghjkmnpqrstvwxyz";
const CODE_LENGTH: usize = 12;
/// Longer than any film.
const MAX_MS: u64 = 24 * 60 * 60 * 1000;
const MAX_NAME: usize = 24;
const MAX_CHAT: usize = 300;
/// Nothing but a chat text needs more than this.
const MAX_ASK: usize = 512;
/// Room for 300 letters of any language, four bytes each.
pub const MAX_MESSAGE: usize = 1536;
pub const REACTIONS: u8 = 6;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role { Phone, Friend }

#[derive(Clone)]
pub struct Code([u8; CODE_LENGTH]);

impl Code {
    pub fn new() -> Result<Self, String> {
        let mut bytes = [0u8; CODE_LENGTH];
        getrandom::fill(&mut bytes).map_err(|error| error.to_string())?;
        Ok(Self(bytes.map(|byte| LETTERS[(byte & 31) as usize])))
    }

    pub fn text(&self) -> String {
        self.0.chunks(4).map(String::from_utf8_lossy).collect::<Vec<_>>().join("-")
    }

    /// Takes the same time however many letters are right, so guesses learn nothing from the clock.
    fn is(&self, given: &[u8; CODE_LENGTH]) -> bool {
        let difference = self.0.iter().zip(given).fold(0u8, |sum, (a, b)| black_box(sum | (a ^ b)));
        black_box(difference) == 0
    }
}

/// Forgives what people type: capitals, spaces, dashes and the letters that look like numbers.
fn read_code(text: &str) -> Option<[u8; CODE_LENGTH]> {
    if text.len() > 40 { return None; }
    let letters: Vec<u8> = text.bytes().filter(|byte| !matches!(byte, b' ' | b'-')).map(|byte| match byte.to_ascii_lowercase() {
        b'i' | b'l' => b'1',
        b'o' => b'0',
        other => other,
    }).collect();
    letters.try_into().ok()
}

const TRIES_EACH: u32 = 10;
const TRIES_ALL: u32 = 200;
const LOCKED: Duration = Duration::from_secs(600);

#[derive(PartialEq, Eq, Debug)]
pub enum Answer { In(Role), Wrong, Wait, CloseAll }

/// Counts wrong codes: ten from one device lock it out for ten minutes, 200 in total close the door for everybody.
#[derive(Default)]
pub struct Tries { devices: HashMap<IpAddr, (u32, Instant)>, all: u32 }

impl Tries {
    pub fn check(&mut self, from: IpAddr, now: Instant, given: &str, phone: Option<&Code>, friend: Option<&Code>) -> Answer {
        if let Some((count, last)) = self.devices.get(&from) {
            if now.duration_since(*last) > LOCKED { self.devices.remove(&from); }
            else if *count >= TRIES_EACH { return Answer::Wait; }
        }
        if let Some(given) = read_code(given) {
            // Both are looked at before answering, so the time does not tell which one was close.
            let phone = phone.is_some_and(|code| code.is(&given));
            let friend = friend.is_some_and(|code| code.is(&given));
            if phone { return Answer::In(Role::Phone); }
            if friend { return Answer::In(Role::Friend); }
        }
        self.all += 1;
        let entry = self.devices.entry(from).or_insert((0, now));
        *entry = (entry.0 + 1, now);
        if self.all >= TRIES_ALL { Answer::CloseAll } else { Answer::Wrong }
    }
}

/// Wrong tries are counted by device. At home every address is one, on the internet a whole block of the new long
/// addresses belongs to one connection.
pub fn device(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(long) => IpAddr::V6((u128::from(long) & !u128::from(u64::MAX)).into()),
        short => short,
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hello { pub code: String, #[serde(default)] pub name: String }

pub fn read_hello(text: &str) -> Option<Hello> {
    if text.len() > MAX_ASK { return None; }
    serde_json::from_str(text).ok()
}

/// The only things a phone or a friend can ask for.
#[derive(Deserialize, Serialize, Clone, PartialEq, Debug)]
#[serde(tag = "do", rename_all = "lowercase", deny_unknown_fields)]
pub enum Ask {
    Play {},
    Pause {},
    Seek { ms: u64 },
    Skip { ms: i64 },
    Speed { x: f64 },
    Volume { v: f64 },
    Mute { on: bool },
    Captions { ms: i64 },
    Next {},
    React { e: u8 },
    Busy { on: bool },
    Ping { c: f64 },
    Chat { text: String },
    /// Where somebody points, 0 to 1 across and down the picture itself.
    Point { x: f64, y: f64 },
    /// Not pointing any more.
    Away {},
}

pub fn read_ask(role: Role, text: &str) -> Option<Ask> {
    let ask: Ask = serde_json::from_str(text).ok()?;
    if text.len() > MAX_ASK && !matches!(ask, Ask::Chat { .. }) { return None; }
    let sane = match ask {
        Ask::Seek { ms } => ms <= MAX_MS,
        Ask::Skip { ms } => ms.unsigned_abs() <= 60_000,
        Ask::Speed { x } => (0.1..=4.0).contains(&x),
        Ask::Volume { v } => (0.0..=100.0).contains(&v),
        Ask::Captions { ms } => ms.unsigned_abs() <= 5_000,
        Ask::React { e } => e < REACTIONS,
        Ask::Ping { c } => c.is_finite(),
        Ask::Point { x, y } => on_picture(x, y),
        _ => true,
    };
    // Volume, captions and the next episode belong to the person whose screen it is.
    let theirs = match role {
        Role::Phone => !matches!(ask, Ask::React { .. } | Ask::Busy { .. } | Ask::Speed { .. } | Ask::Chat { .. } | Ask::Point { .. } | Ask::Away {}),
        Role::Friend => matches!(ask, Ask::Play {} | Ask::Pause {} | Ask::Seek { .. } | Ask::Speed { .. } | Ask::React { .. } | Ask::Busy { .. } | Ask::Ping { .. } | Ask::Chat { .. } | Ask::Point { .. } | Ask::Away {}),
    };
    (sane && theirs).then_some(ask)
}

pub fn on_picture(x: f64, y: f64) -> bool { (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y) }

/// Plain text for showing: no control or direction characters, never longer than asked.
pub fn clean(text: &str, longest: usize) -> String {
    let text: String = text.chars()
        .filter(|letter| !letter.is_control() && !matches!(letter, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}'))
        .take(longest).collect();
    text.trim().to_string()
}

pub fn clean_name(text: &str) -> String {
    let name = clean(text, MAX_NAME);
    if name.is_empty() { "Friend".into() } else { name }
}

/// Nothing when there is nothing left to show.
pub fn clean_chat(text: &str) -> Option<String> {
    let text = clean(&text.replace(['\n', '\r', '\t'], " "), MAX_CHAT);
    (!text.is_empty()).then_some(text)
}

/// Only ids from public film lists go out. An add-on's own ids could say something about an account.
fn public_id(id: String) -> Option<String> {
    let known = id.strip_prefix("tt").is_some_and(|rest| rest.starts_with(|letter: char| letter.is_ascii_digit()))
        || ["tmdb:", "tvdb:", "kitsu:", "mal:", "anilist:", "anidb:"].iter().any(|start| id.starts_with(start));
    (known && id.len() <= 60 && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b':' | b'-' | b'_'))).then_some(id)
}

/// What the app on this PC reports. Anything else in the message, like an address, is not read at all.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Playing {
    title: String,
    subtitle: Option<String>,
    r#type: Option<String>,
    meta_id: Option<String>,
    video_id: Option<String>,
    duration_ms: Option<f64>,
    time_ms: f64,
    pub paused: bool,
    buffering: bool,
    speed: f64,
    skip_ms: f64,
    volume: f64,
    muted: bool,
    has_next: bool,
    has_captions: bool,
    caption_delay_ms: f64,
}

impl Default for Playing {
    fn default() -> Self {
        Self {
            title: String::new(), subtitle: None, r#type: None, meta_id: None, video_id: None, duration_ms: None, time_ms: 0.0,
            paused: true, buffering: false, speed: 1.0, skip_ms: 10_000.0, volume: 100.0, muted: false, has_next: false, has_captions: false, caption_delay_ms: 0.0,
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum FromApp {
    State(Box<Playing>),
    Nothing,
    React { e: u8 },
    Chat { text: String },
    Point { x: f64, y: f64 },
    Away,
    /// Somebody changed the playback for everybody. 0 is the person at this PC.
    Did { id: u64, what: Deed },
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Deed { Play, Pause, Seek, Speed }

/// The same moment twice: once for the phone, once for friends.
pub fn views(playing: Playing, at: f64) -> (Value, Value) {
    let ms = |value: f64| if value.is_finite() { value.clamp(0.0, MAX_MS as f64).round() } else { 0.0 };
    let shared = json!({
        "t": "state", "at": at,
        "title": clean(&playing.title, 200), "subtitle": playing.subtitle.map(|text| clean(&text, 200)),
        "metaId": playing.meta_id.and_then(public_id),
        "durationMs": playing.duration_ms.map(ms), "timeMs": ms(playing.time_ms),
        "paused": playing.paused, "buffering": playing.buffering, "speed": playing.speed.clamp(0.1, 4.0),
    });
    let mut phone = shared.clone();
    phone["volume"] = json!(playing.volume.clamp(0.0, 100.0));
    phone["skipMs"] = json!(ms(playing.skip_ms));
    phone["muted"] = json!(playing.muted);
    phone["hasNext"] = json!(playing.has_next);
    phone["hasCaptions"] = json!(playing.has_captions);
    phone["captionDelayMs"] = json!(playing.caption_delay_ms.round());
    let mut friend = shared;
    friend["type"] = json!(playing.r#type.filter(|kind| kind.len() <= 20 && kind.bytes().all(|byte| byte.is_ascii_alphanumeric())));
    friend["videoId"] = json!(playing.video_id.and_then(public_id));
    (phone, friend)
}

/// So many messages at once, then so many each second. Dragging a slider fits, flooding doesn't.
pub struct Pace { left: f64, last: Instant, most: f64, each_second: f64 }

impl Pace {
    fn of(now: Instant, most: f64, each_second: f64) -> Self { Self { left: most, last: now, most, each_second } }

    pub fn new(now: Instant) -> Self { Self::of(now, 40.0, 20.0) }

    /// A pointer reports 15 times a second. It is counted apart, so moving it never uses up what play and pause
    /// need, and after a hiccup of the Wi-Fi some seconds of it may arrive at once.
    pub fn pointer(now: Instant) -> Self { Self::of(now, 120.0, 30.0) }

    /// What one person can write.
    pub fn chat(now: Instant) -> Self { Self::of(now, 5.0, 0.5) }

    /// What all guests together can write, so leaving and coming back gains nothing.
    pub fn whole_chat(now: Instant) -> Self { Self::of(now, 20.0, 4.0) }

    pub fn allow(&mut self, now: Instant) -> bool {
        self.left = (self.left + now.duration_since(self.last).as_secs_f64() * self.each_second).min(self.most);
        self.last = now;
        if self.left < 1.0 { return false; }
        self.left -= 1.0;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: IpAddr = IpAddr::V4(std::net::Ipv4Addr::new(192, 168, 1, 20));
    const B: IpAddr = IpAddr::V4(std::net::Ipv4Addr::new(192, 168, 1, 21));

    #[test]
    fn codes_are_long_and_new() {
        let codes: std::collections::HashSet<String> = (0..500).map(|_| Code::new().unwrap().text()).collect();
        assert_eq!(codes.len(), 500);
        assert!(codes.iter().all(|code| code.len() == 14));
    }

    #[test]
    fn only_the_right_code_opens() {
        let (phone, friend) = (Code(*b"0123456789ab"), Code(*b"zzzz1111kkkk"));
        let now = Instant::now();
        // A new counter each time, so the lock does not get in the way.
        let ask = |text: &str, friend: Option<&Code>| Tries::default().check(A, now, text, Some(&phone), friend);
        assert_eq!(ask("0123-4567-89ab", Some(&friend)), Answer::In(Role::Phone));
        assert_eq!(ask(" O123 4567 89AB", Some(&friend)), Answer::In(Role::Phone));
        assert_eq!(ask("zzzz-1111-kkkk", Some(&friend)), Answer::In(Role::Friend));
        // Switched off means closed, also for the code that used to be right.
        assert_eq!(ask("zzzz-1111-kkkk", None), Answer::Wrong);
        for wrong in ["", "0123", "0123-4567-89ac", "1123-4567-89ab", "0123-4567-89ab0", "éééééé", &"0".repeat(9000)] {
            assert_eq!(ask(wrong, Some(&friend)), Answer::Wrong, "{wrong}");
        }
    }

    #[test]
    fn guessing_gets_locked_out() {
        let code = Code(*b"0123456789ab");
        let start = Instant::now();
        let mut tries = Tries::default();
        for _ in 0..TRIES_EACH { assert_eq!(tries.check(A, start, "nope", Some(&code), None), Answer::Wrong); }
        // Even the right code has to wait now, but only on that device.
        assert_eq!(tries.check(A, start, "0123456789ab", Some(&code), None), Answer::Wait);
        assert_eq!(tries.check(B, start, "0123456789ab", Some(&code), None), Answer::In(Role::Phone));
        assert_eq!(tries.check(A, start + LOCKED + Duration::from_secs(1), "0123456789ab", Some(&code), None), Answer::In(Role::Phone));
    }

    #[test]
    fn many_devices_close_the_door() {
        let mut tries = Tries::default();
        let now = Instant::now();
        let last = (0..TRIES_ALL).map(|index| tries.check(IpAddr::from([10, 0, 0, index as u8]), now, "nope", None, None)).last();
        assert_eq!(last, Some(Answer::CloseAll));
    }

    #[test]
    fn only_known_requests_pass() {
        for good in [r#"{"do":"play"}"#, r#"{"do":"skip","ms":-10000}"#, r#"{"do":"seek","ms":5000}"#, r#"{"do":"volume","v":40}"#, r#"{"do":"captions","ms":250}"#, r#"{"do":"next"}"#] {
            assert!(read_ask(Role::Phone, good).is_some(), "{good}");
        }
        for bad in [
            "", "null", "[]", "play", r#"{"do":"open"}"#, r#"{"do":"play","url":"http://x"}"#, r#"{"do":"seek"}"#, r#"{"do":"seek","ms":-1}"#, r#"{"do":"seek","ms":1e30}"#,
            r#"{"do":"seek","ms":99999999999}"#, r#"{"do":"skip","ms":-9223372036854775808}"#, r#"{"do":"volume","v":101}"#, r#"{"do":"volume","v":null}"#,
            r#"{"do":"seek","ms":"5"}"#, r#"{"do":"play"} {"do":"play"}"#, r#"{"do":"react","e":1}"#,
        ] {
            assert!(read_ask(Role::Phone, bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn friends_only_share_the_playback() {
        for good in [r#"{"do":"pause"}"#, r#"{"do":"speed","x":1.5}"#, r#"{"do":"react","e":5}"#, r#"{"do":"busy","on":true}"#] {
            assert!(read_ask(Role::Friend, good).is_some(), "{good}");
        }
        for bad in [r#"{"do":"volume","v":40}"#, r#"{"do":"mute","on":true}"#, r#"{"do":"next"}"#, r#"{"do":"captions","ms":1}"#, r#"{"do":"speed","x":0}"#, r#"{"do":"react","e":6}"#] {
            assert!(read_ask(Role::Friend, bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn nothing_private_goes_out() {
        let text = r#"{"t":"state","title":"A\u202e film\n","type":"movie","metaId":"tt0063350","videoId":"mydebrid:secret-key","videoUrl":"https://debrid.example/secret-key/film.mkv","poster":"https://posters.example/secret-key/1.jpg","timeMs":1200.4,"paused":false,"volume":30}"#;
        let Ok(FromApp::State(playing)) = serde_json::from_str(text) else { panic!() };
        let (phone, friend) = views(*playing, 5.0);
        for view in [&phone, &friend] {
            assert!(!view.to_string().contains("secret"));
            assert_eq!(view["title"], "A film");
            assert_eq!(view["metaId"], "tt0063350");
            assert_eq!(view["timeMs"], 1200.0);
        }
        assert!(friend["videoId"].is_null() && friend.get("volume").is_none());
        assert_eq!(phone["volume"], 30.0);
        assert_eq!(public_id("tt0944947:1:3".into()).as_deref(), Some("tt0944947:1:3"));
        assert_eq!(public_id("tt1/../x".into()), None);
    }

    #[test]
    fn names_are_plain_and_short() {
        assert_eq!(clean_name(""), "Friend");
        assert_eq!(clean_name("\u{202e}\u{0}"), "Friend");
        assert_eq!(clean_name(&"x".repeat(100)).len(), MAX_NAME);
        assert_eq!(clean_name("<b>Al</b>"), "<b>Al</b>"); // the pages show it as text
    }

    #[test]
    fn floods_are_stopped() {
        let start = Instant::now();
        let mut pace = Pace::new(start);
        assert_eq!((0..100).filter(|_| pace.allow(start)).count(), 40);
        assert!(pace.allow(start + Duration::from_secs(5)));

        let mut pointer = Pace::pointer(start);
        assert_eq!((0..1000).filter(|_| pointer.allow(start)).count(), 120);
        let mut chat = Pace::chat(start);
        assert_eq!((0..100).filter(|_| chat.allow(start)).count(), 5);
        assert!(!chat.allow(start + Duration::from_secs(1)));
        assert!(chat.allow(start + Duration::from_secs(2)));
    }

    #[test]
    fn pointing_and_pressing_is_no_flood() {
        let start = Instant::now();
        let (mut pace, mut pointer) = (Pace::new(start), Pace::pointer(start));
        // Two minutes of moving the pointer while dragging the time line, which asks ten times a second.
        for step in 0..1800u64 { assert!(pointer.allow(start + Duration::from_micros(step * 66_667)), "{step}"); }
        for step in 0..1200u64 { assert!(pace.allow(start + Duration::from_millis(step * 100)), "{step}"); }
        // The Wi-Fi hangs for five seconds, then everything arrives at once.
        let later = start + Duration::from_secs(130);
        assert!((0..75).all(|_| pointer.allow(later)));
    }

    #[test]
    fn chat_and_pointer_come_from_friends_only() {
        for good in [r#"{"do":"chat","text":"hi"}"#, r#"{"do":"point","x":0,"y":1}"#, r#"{"do":"point","x":0.25,"y":0.5}"#, r#"{"do":"away"}"#] {
            assert!(read_ask(Role::Friend, good).is_some(), "{good}");
            assert!(read_ask(Role::Phone, good).is_none(), "{good}");
        }
        for bad in [
            r#"{"do":"chat"}"#, r#"{"do":"chat","text":5}"#, r#"{"do":"chat","text":"hi","name":"Host"}"#, r#"{"do":"point","x":1.01,"y":0}"#, r#"{"do":"point","x":-0.1,"y":0}"#,
            r#"{"do":"point","x":0.5}"#, r#"{"do":"point","x":null,"y":0}"#, r#"{"do":"point","x":0,"y":0,"id":3}"#, r#"{"do":"away","id":3}"#, r#"{"do":"did","id":0,"what":"pause"}"#,
        ] {
            assert!(read_ask(Role::Friend, bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn chat_is_plain_and_short() {
        assert_eq!(clean_chat("  a\u{202e}b\nc\u{0} ").as_deref(), Some("ab c"));
        assert_eq!(clean_chat(" \n\u{200b} "), None);
        assert_eq!(clean_chat("<img src=x onerror=alert(1)>").as_deref(), Some("<img src=x onerror=alert(1)>")); // the app shows it as text
        // 300 letters of any language get through whole, the rest is cut.
        for letter in ["x", "ж", "語", "🎬"] {
            let ask = json!({ "do": "chat", "text": letter.repeat(300) }).to_string();
            assert!(ask.len() <= MAX_MESSAGE);
            let Some(Ask::Chat { text }) = read_ask(Role::Friend, &ask) else { panic!("{letter}") };
            assert_eq!(clean_chat(&text).unwrap(), letter.repeat(300));
            assert_eq!(clean_chat(&letter.repeat(400)).unwrap().chars().count(), 300);
        }
        // The bigger limit is for texts only.
        assert!(read_ask(Role::Friend, &format!(r#"{{"do":"play"{}}}"#, " ".repeat(600))).is_none());
        assert!(read_hello(&format!(r#"{{"code":"{}"}}"#, "0".repeat(600))).is_none());
    }
}
