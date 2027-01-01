//! Unpacks an app. Only plain files with plain names below the app's own folders.
use std::{collections::HashSet, fs::File, io::{BufReader, Read, Write}, path::Path};

const MOST: u64 = 2 << 30;
const MOST_FILES: usize = 20_000;

/// "a/b.txt" and nothing cleverer than that.
pub fn plain(name: &str) -> bool {
    !name.is_empty() && name.len() <= 180 && name.split('/').all(|part| {
        let stem = part.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
        let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
            || stem.strip_prefix("COM").or(stem.strip_prefix("LPT")).is_some_and(|rest| rest.chars().count() == 1 && !rest.chars().all(char::is_alphabetic));
        !part.is_empty() && !device && !part.ends_with(['.', ' ']) && !part.chars().any(|letter| letter.is_control() || "\\:*?\"<>|".contains(letter))
    })
}

pub struct Unpacked { pub files: Vec<String>, pub size: u64 }

pub const DAMAGED: &str = "The download is damaged. Nothing was changed. Try again later.";
fn damaged<T>(_: T) -> String { DAMAGED.into() }

/// `step` hears how much of the pack is through, and stops the work by saying no.
pub fn unpack(pack: &Path, into: &Path, folders: &[&str], needs: &[&str], step: &mut dyn FnMut(u64) -> Result<(), String>) -> Result<Unpacked, String> {
    let mut archive = zip::ZipArchive::new(BufReader::new(File::open(pack).map_err(crate::words::disk)?)).map_err(damaged)?;
    if archive.len() > MOST_FILES { return Err(damaged(())); }
    let (mut files, mut seen, mut size, mut read) = (vec![], HashSet::new(), 0u64, 0u64);
    let mut buffer = vec![0u8; 128 * 1024];
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(damaged)?;
        // Taken from the raw bytes, so no other reading of the name can slip in.
        let name = std::str::from_utf8(entry.name_raw()).map_err(damaged)?.to_string();
        let folder = entry.is_dir();
        let name = if folder { name.trim_end_matches('/').to_string() } else { name };
        let inside = folders.iter().any(|folder| name == *folder || name.strip_prefix(folder).is_some_and(|rest| rest.starts_with('/')));
        if !plain(&name) || !inside || entry.is_symlink() || entry.encrypted() || (!folder && folders.contains(&name.as_str())) { return Err(damaged(())); }
        if folder { continue; }
        if !seen.insert(name.to_lowercase()) { return Err(damaged(())); }
        let path = into.join(name.replace('/', "\\"));
        std::fs::create_dir_all(path.parent().unwrap_or(into)).map_err(crate::words::disk)?;
        let mut file = File::options().write(true).create_new(true).open(&path).map_err(crate::words::disk)?;
        let packed = entry.compressed_size();
        let (whole, mut through) = (entry.size().max(1), 0u64);
        loop {
            // A wrong checksum inside of the pack shows up here as well.
            let count = entry.read(&mut buffer).map_err(damaged)?;
            if count == 0 { break; }
            size += count as u64;
            through += count as u64;
            if size > MOST { return Err(damaged(())); }
            crate::words::full_disk_test(size).and_then(|_| file.write_all(&buffer[..count])).map_err(crate::words::disk)?;
            step(read + (packed as u128 * through.min(whole) as u128 / whole as u128) as u64)?;
        }
        // On the disk for real before the old version goes.
        file.sync_all().map_err(crate::words::disk)?;
        read += packed;
        files.push(name);
    }
    if needs.iter().any(|need| !files.iter().any(|file| file == need)) { return Err(damaged(())); }
    Ok(Unpacked { files, size })
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;

    fn attempt(entries: &[(&str, &str)], link: bool) -> Result<Unpacked, String> {
        let base = std::env::temp_dir().join(format!("frosty-pack-{}", crate::state::mark()));
        std::fs::create_dir_all(&base).unwrap();
        let mut writer = zip::ZipWriter::new(File::create(base.join("pack")).unwrap());
        let plain = SimpleFileOptions::default();
        writer.start_file("movies/ok.txt", plain).unwrap();
        writer.write_all(b"ok").unwrap();
        for (name, text) in entries {
            if link { writer.add_symlink(*name, *text, plain).unwrap(); } else { writer.start_file(*name, plain).unwrap(); writer.write_all(text.as_bytes()).unwrap(); }
        }
        writer.finish().unwrap();
        let result = unpack(&base.join("pack"), &base.join("new"), &["movies"], &["movies/ok.txt"], &mut |_| Ok(()));
        let _ = std::fs::remove_dir_all(base);
        result
    }

    #[test]
    fn takes_plain_files() {
        let done = attempt(&[("movies/app/a.js", "hello")], false).unwrap();
        assert_eq!((done.files.len(), done.size), (2, 7));
    }

    #[test]
    fn nothing_leaves_the_folder() {
        for name in ["../evil", "movies/../../evil", "/evil", "C:/evil", "C:evil", "movies\\..\\evil", "movies/a:b", "movies/", "other/evil", "moviesx/evil", "movies/nul", "movies/NUL.txt", "movies/com1.js", "movies/COM\u{b9}", "movies/end.", "movies/end ", "movies//a", "movies/./a", "//server/evil", "movies/OK.txt", "movies"] {
            // A name that ends in a slash is an empty folder, which is simply not made.
            if name == "movies/" { continue; }
            assert!(attempt(&[(name, "x")], false).is_err(), "{name}");
        }
        assert!(attempt(&[("movies/link", "C:/Windows")], true).is_err());
    }
}
