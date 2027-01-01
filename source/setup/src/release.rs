//! What the newest release offers. All apps come from this one place. Every release carries suite.json with all parts, also those that did not change:
//! they point to the older release that holds their file, so one app's update never hides another's.
use crate::{apps::{Kind, APPS}, net::{self, say, Asset, Fail, Release, SUITE}, state};
use serde::Deserialize;
use std::collections::BTreeMap;

pub const MANIFEST: &str = "suite.json";
/// The name of the Frostysuite program among the parts.
pub const SELF: &str = "suite";

#[derive(Deserialize)]
struct Manifest { format: u32, parts: BTreeMap<String, Entry> }
#[derive(Deserialize)]
struct Entry { version: String, release: String, file: String, size: u64, sha256: String, #[serde(default)] unpacked: u64 }

#[derive(Clone)]
pub struct Offer { pub version: String, pub address: String, pub repo: &'static str, pub asset: Asset, pub unpacked: u64 }

/// Every part with what there is, or in words why it cannot be had.
pub type Offers = BTreeMap<String, Result<Offer, String>>;
pub const NOT_YET: &str = "Not available yet";
const WRONG: &str = "The file on GitHub does not match its list, so it was not taken.";

fn parse(bytes: &[u8]) -> Result<Manifest, Fail> {
    let manifest: Manifest = serde_json::from_slice(bytes).map_err(|_| say("The list of apps on GitHub cannot be read. Try again later."))?;
    if manifest.format != 1 { return Err(say("This Frostysuite is too old for the list on GitHub. Download the newest one.")); }
    Ok(manifest)
}

fn usable(entry: &Entry, file: &str, most: u64) -> bool {
    entry.file == file && net::good_tag(&entry.release) && net::good_sum(&entry.sha256) && state::number(&entry.version).is_some() && (1..=most).contains(&entry.size) && entry.unpacked <= 2 << 30
}

/// Our own release: Frostysuite itself and every app that comes as a pack.
pub fn ours() -> Result<Offers, Fail> {
    let newest = Release::read(SUITE, None)?;
    let list = newest.asset(MANIFEST).ok_or(Fail::Nothing)?;
    let manifest = parse(&net::text(SUITE, &newest.tag, MANIFEST, &list)?)?;
    let wanted = APPS.iter().map(|app| match app.kind { Kind::Pack { file, .. } => (app.id, file, 1 << 30), Kind::Own { file, .. } => (app.id, file, 200 << 20) }).chain([(SELF, crate::places::EXE, 100 << 20)]);
    let mut others: BTreeMap<String, Release> = BTreeMap::new();
    let mut offers = Offers::new();
    for (id, file, most) in wanted {
        let Some(entry) = manifest.parts.get(id) else { offers.insert(id.into(), Err(NOT_YET.into())); continue };
        if !usable(entry, file, most) { return Err(say("The list of apps on GitHub cannot be read. Try again later.")); }
        if entry.release != newest.tag && !others.contains_key(&entry.release) {
            match Release::read(SUITE, Some(&entry.release)) {
                Ok(release) => { others.insert(entry.release.clone(), release); }
                Err(Fail::Nothing) => { offers.insert(id.into(), Err(NOT_YET.into())); continue }
                Err(fail) => return Err(fail),
            }
        }
        let release = others.get(&entry.release).unwrap_or(&newest);
        // The list and GitHub have to agree on the file. If not, somebody changed one of them.
        let asset = release.asset(file).ok_or(NOT_YET).and_then(|asset| if asset.size == entry.size && asset.sha256 == entry.sha256.to_lowercase() { Ok(asset) } else { Err(WRONG) });
        offers.insert(id.into(), asset.map_err(String::from).map(|asset| Offer { version: entry.version.clone(), address: net::address(SUITE, Some(&entry.release), file), repo: SUITE, asset, unpacked: if entry.unpacked > 0 { entry.unpacked } else { entry.size * 3 } }));
    }
    Ok(offers)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bad_entries_are_refused() {
        let entry = |change: fn(&mut Entry)| { let mut entry = Entry { version: "1.0.0".into(), release: "a1".into(), file: "Movies.pack".into(), size: 5, sha256: "a".repeat(64), unpacked: 9 }; change(&mut entry); usable(&entry, "Movies.pack", 10) };
        assert!(entry(|_| {}));
        assert!(!entry(|entry| entry.size = 11));
        assert!(!entry(|entry| entry.size = 0));
        assert!(!entry(|entry| entry.file = "../Movies.pack".into()));
        assert!(!entry(|entry| entry.release = "a/../b".into()));
        assert!(!entry(|entry| entry.sha256 = "a".into()));
        assert!(!entry(|entry| entry.version = "new".into()));
    }
}
