//! What gets saved: everything goes into one folder, Videos\frostysuite, and nothing is ever written over.
use std::{io, os::windows::process::CommandExt, path::{Path, PathBuf}, time::Duration};

const PART: &str = "unfinished.part";

fn folder() -> io::Result<PathBuf> {
    // Tests must not fill the real folder.
    let test = if cfg!(debug_assertions) { std::env::var_os("FROSTY_VIDEOS").map(PathBuf::from) } else { None };
    let folder = test.or_else(|| Some(dirs::video_dir()?.join("frostysuite"))).ok_or(io::ErrorKind::NotFound)?;
    std::fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// "The title at 1h 02m 33s", with only what Windows allows in a file name.
pub fn name(title: &str, at: f64) -> String {
    let clean: String = title.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c }).collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(100).collect::<String>();
    let clean = clean.trim_matches(['.', ' ']);
    let seconds = at.max(0.0) as u64;
    let (hours, minutes, seconds) = (seconds / 3600, seconds / 60 % 60, seconds % 60);
    let time = if hours > 0 { format!("{hours}h {minutes:02}m {seconds:02}s") } else { format!("{minutes}m {seconds:02}s") };
    format!("{} at {time}", if clean.is_empty() { "Video" } else { clean })
}

/// Finds a free name and returns it after `write` made the file.
pub fn save(name: &str, ending: &str, write: impl Fn(&Path) -> io::Result<()>) -> io::Result<String> {
    let folder = folder()?;
    let file = (1..).map(|n| if n == 1 { format!("{name}.{ending}") } else { format!("{name} ({n}).{ending}") })
        .find(|file| !folder.join(file).exists()).ok_or(io::ErrorKind::AlreadyExists)?;
    write(&folder.join(&file))?;
    Ok(file)
}

/// A file saved here before. Only a plain name inside the folder counts.
pub fn saved(name: &str) -> Option<PathBuf> {
    if name.contains(['/', '\\', ':', '"']) || !(name.ends_with(".mp4") || name.ends_with(".jpg")) { return None; }
    Some(folder().ok()?.join(name)).filter(|path| path.is_file())
}

pub fn show(path: &Path) -> io::Result<()> {
    // Explorer has its own idea of quotes, so the argument is handed over as it is. The name can't hold any.
    std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", path.display())).spawn().map(drop)
}

/// A clip that is still being made. Gone when it is dropped, unless it was renamed.
pub struct Part(PathBuf);

impl Part {
    pub fn new() -> io::Result<Part> {
        let part = Part(folder()?.join(PART));
        let _ = std::fs::remove_file(&part.0);
        Ok(part)
    }

    pub fn path(&self) -> &Path { &self.0 }
}

impl Drop for Part {
    fn drop(&mut self) {
        let path = self.0.clone();
        // ffmpeg may hold on to it for a moment after it was ended.
        std::thread::spawn(move || for _ in 0..20 {
            match std::fs::remove_file(&path) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => std::thread::sleep(Duration::from_millis(100)),
                _ => return,
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn readable_names() {
        assert_eq!(name("Spider-Man: Far / Away?", 3753.9), "Spider-Man Far Away at 1h 02m 33s");
        assert_eq!(name(" .. ", 65.0), "Video at 1m 05s");
        assert!(name(&"é".repeat(500), 0.0).chars().count() < 120);
    }

    #[test]
    fn only_our_own_files() {
        for bad in ["..\\a.mp4", "C:\\a.mp4", "a/b.mp4", "a.exe", "a\".mp4", "not there.mp4"] { assert!(saved(bad).is_none(), "{bad}"); }
    }
}
