//! Where everything goes. Test builds only ever work in the folders they are told, never in the real ones.
use std::{path::{Path, PathBuf}, sync::{Arc, RwLock}};
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{FOLDERID_Desktop, FOLDERID_LocalAppData, FOLDERID_ProgramFilesX64, FOLDERID_Programs, FOLDERID_RoamingAppData, SHGetKnownFolderPath, KF_FLAG_DEFAULT};

pub const EXE: &str = "Frostysuite.exe";
pub const OWN: &str = ".frostysuite";

#[derive(Clone)]
pub struct Places {
    /// Our folder with the program and the apps.
    pub root: PathBuf,
    /// The programs of this user. Clipper and Stremio are looked for here.
    pub programs: PathBuf,
    pub menu: PathBuf,
    pub desktop: PathBuf,
    /// Settings and history of the apps. Only deleted when asked for.
    pub personal: PathBuf,
    /// Where programs for the whole PC are, like OBS Studio.
    pub shared: PathBuf,
    /// The entry in Windows' list of apps.
    pub key: String,
    /// Where Windows keeps what starts with it, and what of that is switched off.
    pub run: String,
    pub run_off: String,
    /// Where the Movies companion answers.
    pub port: u16,
}

#[cfg(debug_assertions)]
pub fn test(name: &str) -> Option<String> { std::env::var(format!("FROSTY_SETUP_{name}")).ok().filter(|text| !text.is_empty()) }
#[cfg(not(debug_assertions))]
pub fn test(_name: &str) -> Option<String> { None }

fn known(id: &windows::core::GUID) -> PathBuf {
    unsafe {
        // Without a real folder nothing may go on, or files would land somewhere else.
        let text = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).expect("Windows does not tell where its folders are");
        let path = PathBuf::from(text.to_string().unwrap_or_default());
        CoTaskMemFree(Some(text.0 as *const _));
        assert!(path.is_absolute());
        path
    }
}

static PLACES: RwLock<Option<Arc<Places>>> = RwLock::new(None);

pub fn get() -> Arc<Places> {
    if let Some(places) = PLACES.read().unwrap_or_else(|broken| broken.into_inner()).as_ref() { return places.clone(); }
    let mut places = usual();
    // The installed program knows its folder by where it stands, a fresh download by Windows' list of apps.
    let beside = std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.to_path_buf()));
    if let Some(root) = beside.into_iter().chain(crate::shell::registered(&places.key)).find(|root| settled(root)) { places.root = root; }
    PLACES.write().unwrap_or_else(|broken| broken.into_inner()).get_or_insert_with(|| Arc::new(places)).clone()
}

fn settled(root: &Path) -> bool { root.is_absolute() && root.join(OWN).join("installed.json").is_file() }

/// The folder somebody picked. Inside of it we take one of our own, unless it is called Frostysuite already.
pub fn choose(picked: &Path) -> Result<(), String> {
    let places = get();
    if settled(&places.root) { return Err("Frostysuite is installed already. To move it, remove it first.".into()); }
    let named = picked.file_name().is_some_and(|name| name.eq_ignore_ascii_case("Frostysuite"));
    let root = if named { picked.to_path_buf() } else { picked.join("Frostysuite") };
    if !root.is_absolute() || root.as_os_str().len() > 120 { return Err("That folder cannot be used. Pick another one.".into()); }
    if root.starts_with(std::env::temp_dir()) { return Err("Windows empties that folder now and then. Pick another one.".into()); }
    // Tried for real, because only that tells whether we may write there.
    let (had, trial) = (root.exists(), root.join(format!("{OWN}-{}", crate::state::mark())));
    let works = std::fs::create_dir_all(&trial).and_then(|_| std::fs::remove_dir(&trial)).is_ok();
    if !had { let _ = std::fs::remove_dir(&root); }
    if !works { return Err("Windows does not let programs write there. Pick another folder.".into()); }
    *PLACES.write().unwrap_or_else(|broken| broken.into_inner()) = Some(Arc::new(Places { root, ..(*places).clone() }));
    Ok(())
}

fn usual() -> Places {
    #[cfg(debug_assertions)]
    {
        let base = PathBuf::from(test("BASE").expect("a test build needs FROSTY_SETUP_BASE, so it never touches the real folders"));
        Places {
            root: base.join("Programs").join("Frostysuite"), programs: base.join("Programs"), menu: base.join("menu"), desktop: base.join("desktop"),
            personal: base.join("personal").join("frostysuite"), shared: base.join("Program Files"),
            run: format!("Software\\{}\\Run", test("KEY").unwrap_or_default()), run_off: format!("Software\\{}\\Off", test("KEY").unwrap_or_default()),
            key: test("KEY").expect("a test build needs FROSTY_SETUP_KEY"),
            port: test("PORT").and_then(|text| text.parse().ok()).expect("a test build needs FROSTY_SETUP_PORT"),
        }
    }
    #[cfg(not(debug_assertions))]
    {
        let programs = known(&FOLDERID_LocalAppData).join("Programs");
        Places {
            root: programs.join("Frostysuite"), programs, menu: known(&FOLDERID_Programs), desktop: known(&FOLDERID_Desktop),
            personal: known(&FOLDERID_RoamingAppData).join("frostysuite"), shared: known(&FOLDERID_ProgramFilesX64), key: "Frostysuite".into(), port: 4795,
            run: "Software\\Microsoft\\Windows\\CurrentVersion\\Run".into(), run_off: "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run".into(),
        }
    }
}

#[cfg(debug_assertions)]
#[allow(dead_code)]
fn unused_in_tests() { let _ = [known(&FOLDERID_Desktop), known(&FOLDERID_LocalAppData), known(&FOLDERID_Programs), known(&FOLDERID_RoamingAppData), known(&FOLDERID_ProgramFilesX64)]; }

impl Places {
    pub fn exe(&self) -> PathBuf { self.root.join(EXE) }
    /// Our own notes and work, apart from everything else that may lie in the folder.
    pub fn own(&self) -> PathBuf { self.root.join(OWN) }
    /// Downloads and freshly unpacked files, before they are put in place.
    pub fn new(&self) -> PathBuf { self.own().join("new") }
    /// What was replaced, until the new files have proven themselves.
    pub fn old(&self) -> PathBuf { self.own().join("old") }
    pub fn web(&self) -> PathBuf { self.own().join("window") }
}
