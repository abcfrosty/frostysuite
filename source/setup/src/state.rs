//! What is installed, and which files belong to it. Written in one piece, so a power cut never leaves half a list.
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{collections::BTreeMap, io::Write, path::{Path, PathBuf}, time::{SystemTime, UNIX_EPOCH}};

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
pub struct Installed {
    /// Version of the Frostysuite program itself. Empty when it is not installed.
    pub suite: Option<String>,
    /// When the last look for updates worked, in seconds.
    pub checked: u64,
    pub apps: BTreeMap<String, Part>,
    /// The shortcuts we made, by app.
    pub links: BTreeMap<String, Vec<PathBuf>>,
    /// New versions that turned out broken, by their fingerprint.
    pub refused: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Part {
    pub version: String,
    /// The exchange that brought these files. Tells after a power cut whether it was finished.
    pub swap: String,
    pub size: u64,
    pub files: Vec<String>,
}

pub fn read<T: DeserializeOwned>(path: &Path) -> Option<T> { serde_json::from_slice(&std::fs::read(path).ok()?).ok() }

pub fn write<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    let fresh = path.with_extension("tmp");
    let mut file = std::fs::File::create(&fresh)?;
    file.write_all(&serde_json::to_vec_pretty(value)?)?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(fresh, path)
}

fn file(root: &Path) -> PathBuf { root.join(crate::places::OWN).join("installed.json") }

impl Installed {
    pub fn load(root: &Path) -> Self { read(&file(root)).unwrap_or_default() }
    pub fn save(&self, root: &Path) -> std::io::Result<()> { write(&file(root), self) }
    pub fn forget(root: &Path) -> std::io::Result<()> { std::fs::remove_file(file(root)) }
}

pub fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_secs()) }

/// A name nothing else has.
pub fn mark() -> String { format!("{:x}-{:x}", SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_nanos()), std::process::id()) }

/// Plain numbers with dots, like 1.4.0. Anything else is no version.
pub fn number(text: &str) -> Option<Vec<u32>> {
    let parts: Option<Vec<u32>> = text.split('.').map(|part| if !part.is_empty() && part.len() < 9 && part.bytes().all(|byte| byte.is_ascii_digit()) { part.parse().ok() } else { None }).collect();
    let mut parts = parts.filter(|parts| parts.len() <= 4)?;
    while parts.last() == Some(&0) { parts.pop(); }
    Some(parts)
}

pub fn newer(offered: &str, here: &str) -> bool {
    match (number(offered), number(here)) { (Some(offered), Some(here)) => offered > here, (Some(_), None) => true, _ => false }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_count_like_numbers() {
        assert!(newer("1.10.0", "1.9.9"));
        assert!(newer("2", "1.99"));
        for (offered, here) in [("1.0.0", "1.0"), ("1.0", "1.0.0"), ("0.9", "1.0"), ("1.0-beta", "0.1"), ("", "0.1"), ("1..2", "0.1"), ("v2", "0.1"), ("+3", "0.1")] { assert!(!newer(offered, here), "{offered} {here}"); }
    }
}
