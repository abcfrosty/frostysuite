//! Puts new files in place of the old ones, file by file. Old ones only step aside and come back on any error, also
//! after a power cut in the middle. Whatever else lies in the folder is never touched.
use crate::{places::OWN, state::{self, Installed}};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::{Path, PathBuf}, time::{Duration, Instant}};

/// Files that lay where ours belong but were not ours. They are kept here, never deleted.
const EARLIER: &str = "Earlier files";

#[derive(Serialize, Deserialize)]
struct Journal {
    id: String,
    app: String,
    remove: bool,
    new: Vec<String>,
    /// The files that lay there before, and whether they were ours.
    had: Vec<(String, bool)>,
}

fn note(root: &Path) -> PathBuf { root.join(OWN).join("swap.json") }
fn aside(root: &Path, id: &str) -> PathBuf { root.join(OWN).join("old").join(id) }

/// Scanners and closing programs hold files for a moment.
pub fn rename(from: &Path, to: &Path) -> std::io::Result<()> {
    let begin = Instant::now();
    loop {
        match std::fs::rename(from, to) {
            Err(error) if matches!(error.raw_os_error(), Some(5 | 32 | 33)) && begin.elapsed() < Duration::from_secs(4) => std::thread::sleep(Duration::from_millis(100)),
            result => return result,
        }
    }
}

fn bring(from: &Path, to: &Path) -> std::io::Result<()> {
    if let Some(folder) = to.parent() { std::fs::create_dir_all(folder)?; }
    rename(from, to)
}

fn there(path: &Path) -> bool { std::fs::symlink_metadata(path).is_ok() }

fn die(at: &str) { if crate::places::test("DIE").as_deref() == Some(at) { std::process::exit(99); } }

/// The new files of an app: where they wait, their names, and a last look at them once they are in place.
pub struct Fresh<'a> { pub folder: &'a Path, pub files: &'a [String], pub check: &'a dyn Fn() -> Result<(), String> }

/// Without `fresh` the app is taken away. `known` are the files that are ours. `commit` writes down the new state.
pub fn swap(root: &Path, app: &str, fresh: Option<Fresh>, known: &[String], commit: impl FnOnce(&str) -> std::io::Result<()>) -> Result<(), String> {
    let id = state::mark();
    let old = aside(root, &id);
    std::fs::create_dir_all(&old).map_err(crate::words::disk)?;
    let ours: HashSet<String> = known.iter().map(|name| name.to_lowercase()).collect();
    let new: Vec<String> = fresh.as_ref().map(|fresh| fresh.files.to_vec()).unwrap_or_default();
    let had = known.iter().map(|name| (name.clone(), true)).chain(new.iter().filter(|name| !ours.contains(&name.to_lowercase())).map(|name| (name.clone(), false))).filter(|(name, _)| there(&root.join(name))).collect();
    let journal = Journal { id: id.clone(), app: app.into(), remove: fresh.is_none(), new, had };
    state::write(&note(root), &journal).map_err(crate::words::disk)?;
    let work = || -> Result<(), String> {
        let disk = crate::words::disk;
        for (name, _) in &journal.had { bring(&root.join(name), &old.join(name)).map_err(disk)?; }
        die("between");
        if let Some(fresh) = fresh {
            for (at, name) in journal.new.iter().enumerate() {
                if at == 2 && crate::places::test("BREAK").as_deref() == Some("swap") { return Err(disk(std::io::Error::from_raw_os_error(1117))); }
                let (from, to) = (fresh.folder.join(name), root.join(name));
                // It was there a moment ago, so somebody took it away.
                if !there(&from) { return Err(crate::words::BLOCKED.into()); }
                bring(&from, &to).map_err(disk)?;
            }
            (fresh.check)()?;
        }
        die("before the list");
        commit(&id).map_err(disk)
    };
    if let Err(text) = work() {
        undo(root, &journal)?;
        return Err(text);
    }
    die("after the list");
    finish(root, &journal);
    Ok(())
}

fn undo(root: &Path, journal: &Journal) -> Result<(), String> {
    let old = aside(root, &journal.id);
    let had: HashSet<&String> = journal.had.iter().map(|(name, _)| name).collect();
    let back = || -> std::io::Result<()> {
        for name in &journal.new {
            let place = root.join(name);
            // Still the old one, it never stepped aside.
            if had.contains(name) && !there(&old.join(name)) { continue; }
            if there(&place) { bring(&place, &old.join("unused").join(name))?; }
        }
        for (name, _) in &journal.had { if there(&old.join(name)) { bring(&old.join(name), &root.join(name))?; } }
        Ok(())
    };
    // The note stays, so the next start tries again.
    back().map_err(|_| "The files are held by another program. Restart the PC, then open Frostysuite again and it puts everything back.".to_string())?;
    empty_folders(root, &journal.new);
    let _ = std::fs::remove_file(note(root));
    let _ = std::fs::remove_dir_all(old);
    Ok(())
}

/// Folders that only held our files go as well. One with anything else in it stays by itself.
fn empty_folders(root: &Path, files: &[String]) {
    let mut folders: Vec<&str> = files.iter().flat_map(|name| name.match_indices('/').map(|(at, _)| &name[..at])).collect::<HashSet<_>>().into_iter().collect();
    folders.sort_by_key(|folder| std::cmp::Reverse(folder.len()));
    for folder in folders { let _ = std::fs::remove_dir(root.join(folder)); }
}

fn alike(one: &Path, two: &Path) -> bool { matches!((std::fs::read(one), std::fs::read(two)), (Ok(one), Ok(two)) if one == two) }

fn finish(root: &Path, journal: &Journal) {
    let old = aside(root, &journal.id);
    let mut all_kept = true;
    for (name, _) in journal.had.iter().filter(|(_, ours)| !ours) {
        let file = old.join(name);
        if !there(&file) || alike(&file, &root.join(name)) { continue; }
        let mut place = root.join(EARLIER).join(name);
        if there(&place) { place = root.join(EARLIER).join(&journal.id).join(name); }
        all_kept &= bring(&file, &place).is_ok();
    }
    // Not everything could be kept yet: the note stays and the next start goes on here.
    if !all_kept { return; }
    empty_folders(root, &journal.had.iter().map(|(name, _)| name.clone()).collect::<Vec<_>>());
    let _ = std::fs::remove_file(note(root));
    let _ = std::fs::remove_dir_all(old);
}

/// Ends what a power cut or a crash left half done.
pub fn recover(root: &Path) -> Result<(), String> {
    if there(&note(root)) {
        match state::read::<Journal>(&note(root)) {
            Some(journal) => {
                let part = Installed::load(root).apps.get(&journal.app).map(|part| part.swap.clone());
                let done = if journal.remove { part.is_none() } else { part.as_ref() == Some(&journal.id) };
                if done { finish(root, &journal); } else { undo(root, &journal)?; }
                if there(&note(root)) { return Err("Some files are held by another program. Restart the PC and try again.".into()); }
            }
            // It is written before anything moves, so a broken note means nothing has moved.
            None => { let _ = std::fs::remove_file(note(root)); }
        }
    }
    let _ = std::fs::remove_dir_all(root.join(OWN).join("old"));
    Ok(())
}
