//! The apps of the suite. A new one is one more entry here, a picture in ui/icons/<id>.png and its part in the release.

pub enum Kind {
    /// Comes as a pack from the Frostysuite release and lives in our folder.
    Pack {
        /// The file in the release. Its name in the manifest is the app's id.
        file: &'static str,
        /// The top folders of the pack. Nothing outside of them is ever unpacked.
        folders: &'static [&'static str],
        /// Without these the pack is not whole.
        needs: &'static [&'static str],
        /// What a click starts, below our folder.
        program: &'static str,
        words: &'static str,
        /// Starts the program for a moment without any effect, to see that Windows lets it run.
        trial: &'static [&'static str],
        icon: &'static str,
        /// The name Windows groups the app's windows under.
        group: &'static str,
        /// The page address its player window is started with.
        player_page: bool,
    },
    /// Comes with our releases too, but has its own installer and its own updates. We only fetch and start it.
    Own {
        file: &'static str,
        /// Its folder in the user's programs.
        folder: &'static str,
        /// From this version on it knows `--startup on|off` and `--uninstall`.
        knows: &'static str,
    },
}

/// Starting with Windows, for apps that gain something from it.
pub struct Startup {
    /// The name of its entry with Windows.
    pub entry: &'static str,
    /// Ticked at first.
    pub on: bool,
    pub why: &'static str,
}

/// `programs` are looked for below the user's programs, or below Program Files when they begin with a star.
pub struct Need { pub name: &'static str, pub text: &'static str, pub button: &'static str, pub page: &'static str, pub programs: &'static [&'static str], pub setup: Option<Setup> }

/// The setup of that other program, from its own makers. One exact file we know, so nothing else is ever started.
/// Its window opens and the person goes through it. It updates itself later.
pub struct Setup { pub address: &'static str, pub size: u64, pub sha256: &'static str }

pub struct App {
    pub id: &'static str,
    pub name: &'static str,
    pub line: &'static str,
    /// The color of its light in the window.
    pub tint: &'static str,
    pub kind: Kind,
    /// Another program the app cannot do without.
    pub need: Option<Need>,
    /// Whether the desktop shortcut is ticked at first. The one in the start menu always is.
    pub desktop: bool,
    pub startup: Option<Startup>,
}

pub static APPS: &[App] = &[
    App {
        id: "movies", name: "Movies", line: "Films and shows, clean and fast.", tint: "#3f9dff",
        kind: Kind::Pack {
            file: "Movies.pack",
            folders: &["companion", "movies"],
            needs: &["companion/frosty-companion.exe", "movies/movies.ico", "movies/app/index.html"],
            program: "companion/frosty-companion.exe", words: "--open movies", trial: &["--restore"], icon: "movies/movies.ico",
            group: "FrostySuite.Movies", player_page: true,
        },
        need: Some(Need {
            name: "Stremio", text: "Movies plays with the free Stremio app.", button: "Get Stremio",
            page: "https://www.stremio.com/downloads", programs: &["Stremio/stremio-shell-ng.exe", "LNV/Stremio/stremio-shell-ng.exe"],
            // The version Movies is tried out with. The sum is the one Microsoft's winget list has for it too.
            setup: Some(Setup {
                address: "https://dl.strem.io/stremio-shell-ng/v5.0.27/StremioSetup-v5.0.27_x64.exe", size: 73203376,
                sha256: "51514ca67244b6362c8c56158f58d07c084af388576734a7a06c478e580241bc",
            }),
        }),
        desktop: true,
        startup: Some(Startup { entry: "Frostysuite Movies", on: false, why: "Movies opens faster, and is ready when you want it on your phone." }),
    },
    App {
        id: "clipper", name: "Clipper", line: "Press a key and keep what just happened.", tint: "#ff4a72",
        kind: Kind::Own { file: "Clipper.exe", folder: "Clipper", knows: "2.0.2" },
        need: Some(Need {
            name: "OBS Studio", text: "Clipper records with the free OBS Studio.", button: "Get OBS Studio",
            page: "https://obsproject.com/download", programs: &["*/obs-studio/bin/64bit/obs64.exe"],
            // The sum is the one GitHub and Microsoft's winget list have for it.
            setup: Some(Setup {
                address: "https://github.com/obsproject/obs-studio/releases/download/33.1.0/OBS-Studio-33.1.0-Windows-x64-Installer.exe", size: 194166512,
                sha256: "dd4ad6c5de5ed5ed0883d96b7eb537dae3184b99e873c8d705895b7530d1171d",
            }),
        }),
        desktop: true,
        startup: Some(Startup { entry: "Clipper", on: true, why: "Clipper can only save a moment while it is running." }),
    },
];

pub fn find(id: &str) -> Option<&'static App> { APPS.iter().find(|app| app.id == id) }
