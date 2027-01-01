//! The only way to the internet. Secure addresses only, and only the exact places of our own releases on GitHub,
//! plus the one setup file of a program an app needs (apps.rs).
use sha2::{Digest, Sha256};
use std::{io::{Read, Write}, path::Path, sync::{atomic::{AtomicBool, Ordering}, mpsc}, time::Duration};
use url::Url;

const OWNER: &str = "abcfrosty";
pub const SUITE: &str = "frostysuite";
/// Where GitHub keeps the files of releases. Its download addresses lead there.
const STORES: [&str; 2] = ["objects.githubusercontent.com", "release-assets.githubusercontent.com"];
const QUIET: Duration = Duration::from_secs(30);

/// Set when the person changed their mind.
pub static STOP: AtomicBool = AtomicBool::new(false);
pub const STOPPED: &str = "Stopped.";

pub enum Fail {
    /// GitHub has nothing at this address, or not for us.
    Nothing,
    Say(String),
}
pub fn say(text: &str) -> Fail { Fail::Say(text.into()) }
pub fn offline() -> Fail { say("No connection to GitHub. Check the internet and try again.") }
fn strange() -> Fail { say("GitHub sent something unexpected. Nothing was changed. Try again later.") }

/// Test builds talk to a stand-in on this PC. The rules below still see the real addresses.
fn test_places() -> Option<[(String, &'static str); 4]> {
    let server = crate::places::test("SERVER")?;
    assert!(server.starts_with("http://127.0.0.1:"));
    Some([(format!("{server}/api/"), "https://api.github.com/"), (format!("{server}/web/"), "https://github.com/"), (format!("{server}/files/"), "https://release-assets.githubusercontent.com/"), (format!("{server}/need/"), "https://dl.strem.io/")])
}
fn to_test(url: &Url) -> String {
    let text = url.to_string();
    test_places().and_then(|list| list.iter().find_map(|(test, real)| text.strip_prefix(real).map(|rest| format!("{test}{rest}")))).unwrap_or(text)
}
fn from_test(text: String) -> String {
    test_places().and_then(|list| list.iter().find_map(|(test, real)| text.strip_prefix(test.as_str()).map(|rest| format!("{real}{rest}")))).unwrap_or(text)
}

/// Stands for the repo when the setup of another program is fetched.
pub const OUTSIDE: &str = "";

/// Whether this address may be asked at all. `first` is the one we made ourselves, the others came from GitHub.
fn allowed(url: &Url, repo: &str, first: bool) -> bool {
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() { return false; }
    // GitHub leads on to its own store. What comes from there has to match the sum we know, like everything.
    if repo == OUTSIDE { return if !first { url.host_str().is_some_and(|host| STORES.contains(&host)) } else { crate::apps::APPS.iter().filter_map(|app| app.need.as_ref()?.setup.as_ref()).any(|setup| setup.address == url.as_str()) }; }
    let path = url.path();
    // Written out dots are already gone in a parsed address, hidden ones are not wanted either.
    let clean = !path.contains('%') && !path.contains("//") && !path.contains('\\');
    match url.host_str() {
        Some("api.github.com") => first && clean && path.starts_with(&format!("/repos/{OWNER}/{repo}/releases/")),
        Some("github.com") => clean && (path.starts_with(&format!("/{OWNER}/{repo}/releases/download/")) || (first && path.starts_with(&format!("/{OWNER}/{repo}/releases/latest/download/")))),
        Some(host) => !first && STORES.contains(&host),
        None => false,
    }
}

type Answer = ureq::http::Response<ureq::Body>;

fn ask(url: &str, repo: &str, most_time: Duration) -> Result<Answer, Fail> {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .max_redirects(0).max_redirects_will_error(false).http_status_as_error(false)
        .https_only(crate::places::test("SERVER").is_none())
        .timeout_connect(Some(Duration::from_secs(15))).timeout_recv_response(Some(Duration::from_secs(20))).timeout_global(Some(most_time))
        .tls_config(TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build())
        .user_agent(concat!("Frostysuite/", env!("CARGO_PKG_VERSION")))
        .build().into();
    let mut at = Url::parse(url).map_err(|_| strange())?;
    for step in 0..5 {
        if !allowed(&at, repo, step == 0) { return Err(strange()); }
        let answer = agent.get(to_test(&at)).call().map_err(|_| offline())?;
        match answer.status().as_u16() {
            200 => return Ok(answer),
            301 | 302 | 303 | 307 | 308 => {
                let next = answer.headers().get("location").and_then(|text| text.to_str().ok()).ok_or_else(strange)?;
                at = Url::parse(&from_test(at.join(next).map_err(|_| strange())?.to_string())).map_err(|_| strange())?;
            }
            404 | 410 => return Err(Fail::Nothing),
            403 | 429 => return Err(say("GitHub wants a short break. Try again in an hour.")),
            500..=599 => return Err(say("GitHub has a problem right now. Try again later.")),
            _ => return Err(strange()),
        }
    }
    Err(strange())
}

fn small(url: &str, repo: &str) -> Result<Vec<u8>, Fail> {
    const MOST: u64 = 2 << 20;
    let mut bytes = vec![];
    ask(url, repo, Duration::from_secs(40))?.body_mut().as_reader().take(MOST + 1).read_to_end(&mut bytes).map_err(|_| offline())?;
    if bytes.len() as u64 > MOST { return Err(strange()); }
    Ok(bytes)
}

/// One file of a release, as GitHub itself describes it.
#[derive(Clone)]
pub struct Asset { pub size: u64, pub sha256: String }
pub struct Release { pub tag: String, assets: Vec<(String, Asset)> }

impl Release {
    /// `tag` empty means the newest one.
    pub fn read(repo: &str, tag: Option<&str>) -> Result<Self, Fail> {
        #[derive(serde::Deserialize)]
        struct RawAsset { name: String, size: u64, digest: Option<String> }
        #[derive(serde::Deserialize)]
        struct Raw { tag_name: String, assets: Vec<RawAsset> }
        let what = tag.map_or("latest".to_string(), |tag| format!("tags/{tag}"));
        let raw: Raw = serde_json::from_slice(&small(&format!("https://api.github.com/repos/{OWNER}/{repo}/releases/{what}"), repo)?).map_err(|_| strange())?;
        if !good_tag(&raw.tag_name) || tag.is_some_and(|tag| tag != raw.tag_name) { return Err(strange()); }
        // A file without GitHub's own fingerprint is as good as not there.
        let assets = raw.assets.into_iter().filter_map(|asset| Some((asset.name, Asset { size: asset.size, sha256: asset.digest?.strip_prefix("sha256:").filter(|text| good_sum(text))?.to_lowercase() }))).collect();
        Ok(Self { tag: raw.tag_name, assets })
    }
    pub fn asset(&self, name: &str) -> Option<Asset> { self.assets.iter().find(|(file, _)| file == name).map(|(_, asset)| asset.clone()) }
}

pub fn good_tag(tag: &str) -> bool { !tag.is_empty() && tag.len() <= 64 && tag.starts_with(|letter: char| letter.is_ascii_alphanumeric()) && tag.bytes().all(|byte| byte.is_ascii_alphanumeric() || b".-_".contains(&byte)) }
pub fn good_sum(text: &str) -> bool { text.len() == 64 && text.bytes().all(|byte| byte.is_ascii_hexdigit()) }

pub fn address(repo: &str, tag: Option<&str>, file: &str) -> String {
    match tag {
        Some(tag) => format!("https://github.com/{OWNER}/{repo}/releases/download/{tag}/{file}"),
        None => format!("https://github.com/{OWNER}/{repo}/releases/latest/download/{file}"),
    }
}

/// A small file that has to match what GitHub says about it.
pub fn text(repo: &str, tag: &str, file: &str, expected: &Asset) -> Result<Vec<u8>, Fail> {
    let bytes = small(&address(repo, Some(tag), file), repo)?;
    if bytes.len() as u64 != expected.size || hex(&Sha256::digest(&bytes)) != expected.sha256 { return Err(strange()); }
    Ok(bytes)
}

fn hex(bytes: &[u8]) -> String { bytes.iter().map(|byte| format!("{byte:02x}")).collect() }

/// Whether a file on the disk is exactly the expected one.
pub fn matches(path: &Path, expected: &Asset) -> bool {
    let read = || -> std::io::Result<bool> {
        let mut file = std::fs::File::open(path)?;
        if file.metadata()?.len() != expected.size { return Ok(false); }
        let (mut sum, mut buffer) = (Sha256::new(), vec![0u8; 256 * 1024]);
        loop { match file.read(&mut buffer)? { 0 => break, count => sum.update(&buffer[..count]) } }
        Ok(hex(&sum.finalize()) == expected.sha256)
    };
    read().unwrap_or(false)
}

/// Downloads into `path`. The file only gets its name when every byte is right.
pub fn download(url: &str, repo: &str, path: &Path, expected: &Asset, step: &mut dyn FnMut(u64)) -> Result<(), Fail> {
    let disk = |error| Fail::Say(crate::words::disk(error));
    let answer = ask(url, repo, Duration::from_secs(3 * 3600))?;
    let half = path.with_extension("half");
    let mut file = std::fs::File::create(&half).map_err(disk)?;
    // Read on the side, so a connection that has gone quiet is noticed.
    let (send, receive) = mpsc::sync_channel::<std::io::Result<Vec<u8>>>(16);
    std::thread::spawn(move || {
        let mut reader = answer.into_body().into_reader();
        loop {
            let mut piece = vec![0u8; 64 * 1024];
            let result = reader.read(&mut piece).map(|count| { piece.truncate(count); piece });
            let last = result.as_ref().map_or(true, |piece| piece.is_empty());
            if send.send(result).is_err() || last { break; }
        }
    });
    let (mut sum, mut size, mut quiet) = (Sha256::new(), 0u64, Duration::ZERO);
    let result = loop {
        if STOP.load(Ordering::SeqCst) { break Err(say(STOPPED)); }
        let piece = match receive.recv_timeout(Duration::from_millis(250)) {
            Ok(Ok(piece)) => piece,
            Err(mpsc::RecvTimeoutError::Timeout) if quiet < QUIET => { quiet += Duration::from_millis(250); continue; }
            _ => break Err(say("The connection was lost. Nothing was changed. Try again.")),
        };
        quiet = Duration::ZERO;
        if piece.is_empty() {
            break if size < expected.size { Err(say("The connection was lost. Nothing was changed. Try again.")) } else { Ok(()) };
        }
        size += piece.len() as u64;
        if size > expected.size { break Err(say("The download is not the expected file. Nothing was changed.")); }
        sum.update(&piece);
        if let Err(error) = crate::words::full_disk_test(size).and_then(|_| file.write_all(&piece)) { break Err(disk(error)); }
        step(size);
    };
    let result = result.and_then(|_| if hex(&sum.finalize()) == expected.sha256 { file.sync_all().map_err(disk) } else { Err(say("The download is not the expected file. Nothing was changed.")) });
    drop(file);
    let result = result.and_then(|_| crate::swap::rename(&half, path).map_err(disk));
    if result.is_err() { let _ = std::fs::remove_file(half); }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_releases() {
        let check = |text: &str, first| Url::parse(text).is_ok_and(|url| allowed(&url, "frostysuite", first));
        assert!(check("https://api.github.com/repos/abcfrosty/frostysuite/releases/latest", true));
        assert!(check("https://github.com/abcfrosty/frostysuite/releases/download/v1/Movies.pack", true));
        assert!(check("https://github.com/abcfrosty/frostysuite/releases/download/v1/Movies.pack", false));
        assert!(check("https://github.com/abcfrosty/frostysuite/releases/latest/download/Clipper.exe", true));
        assert!(check("https://release-assets.githubusercontent.com/github-production-release-asset/1?sig=a%2Fb", false));
        for bad in [
            "http://github.com/abcfrosty/frostysuite/releases/download/v1/a", "https://github.com/evil/frostysuite/releases/download/v1/a",
            "https://github.com/abcfrosty/clipper/releases/download/v1/a", "https://github.com/abcfrosty/frostysuite/releases/download/../../../../evil/a",
            "https://github.com/abcfrosty/frostysuite/releases/download/%2e%2e/a", "https://github.com:444/abcfrosty/frostysuite/releases/download/v1/a",
            "https://github.com/abcfrosty/frostysuite/releases/download/..%2f..%2fa", "https://user@github.com/abcfrosty/frostysuite/releases/download/v1/a",
            "https://github.com.evil.com/abcfrosty/frostysuite/releases/download/v1/a", "https://evil.com/", "file:///C:/a", "https://raw.githubusercontent.com/a",
            "https://api.github.com/repos/abcfrosty/other/releases/latest",
        ] { assert!(!check(bad, true) && !check(bad, false), "{bad}"); }
        assert!(!check("https://api.github.com/repos/abcfrosty/frostysuite/releases/latest", false));
        assert!(!check("https://objects.githubusercontent.com/a", true));
    }

    #[test]
    fn only_the_known_setups() {
        let check = |text: &str, repo, first| Url::parse(text).is_ok_and(|url| allowed(&url, repo, first));
        let known = crate::apps::find("movies").and_then(|app| app.need.as_ref()?.setup.as_ref()).unwrap();
        assert!(check(known.address, OUTSIDE, true) && good_sum(known.sha256));
        assert!(!check(known.address, OUTSIDE, false) && !check(known.address, SUITE, true));
        for bad in ["https://dl.strem.io/other.exe", "https://evil.com/a.exe", "https://github.com/abcfrosty//releases/download/v1/a"] { assert!(!check(bad, OUTSIDE, true), "{bad}"); }
    }

    #[test]
    fn tags_are_plain() {
        assert!(good_tag("2027.1.5") && good_tag("v1.0-a_b"));
        for bad in ["", "..", "a/b", ".a", "a b", "a?b", "a%2f"] { assert!(!good_tag(bad), "{bad}"); }
    }
}
