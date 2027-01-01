//! Runs quietly in the tray and answers our own apps on this PC. Each part is its own file:
//! screens and night mode, media (frames, clips, caption timing), and link (phone remote, watch together).
// Also in test builds: as a console program every start without a console opened a Terminal window on the screen.
#![cfg_attr(not(test), windows_subsystem = "windows")]

mod torbox;
mod apps;
mod chat;
mod feeds;
mod guard;
mod link;
mod live;
mod media;
mod mini;
mod night;
mod outside;
mod phone;
mod scheme;
mod updates;

use axum::{middleware, routing::get, Json, Router};
use std::path::PathBuf;
use windows::Win32::System::Recovery::{RegisterApplicationRestart, RESTART_NO_PATCH, RESTART_NO_REBOOT};

/// Where the companion keeps its settings.
pub fn data_dir() -> PathBuf {
    let dir = PathBuf::from(std::env::var("APPDATA").unwrap_or_default()).join("frostysuite").join("companion");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

async fn hello() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "name": "frosty-companion", "version": env!("CARGO_PKG_VERSION"), "parts": ["night", "media", "link", "feeds", "phone", "mini"] }))
}

fn main() {
    #[cfg(debug_assertions)]
    if outside::report() { return; }
    // Tests run with a folder of their own, wherever they were started from.
    if !cfg!(debug_assertions) && outside::left_to_the_desktop() { return; }
    if night::command_line() || apps::command_line() { return; }
    tauri::Builder::default()
        .setup(|app| {
            let router = Router::new()
                .route("/hello", get(hello))
                .nest("/night", night::routes(app.handle().clone()))
                .nest("/media", media::routes())
                .nest("/link", link::routes())
                .nest("/live", live::routes())
                .nest("/phone", phone::routes())
                .nest("/feeds", feeds::routes())
                .nest("/torbox", torbox::routes())
                .nest("/apps", apps::routes())
                .nest("/mini", mini::routes())
                .nest("/chat", chat::routes())
                .merge(apps::door())
                .fallback(apps::files)
                .layer(middleware::from_fn(guard::guard));
            // Taken right here, so a second copy stops instead of running without an address.
            let listener = std::net::TcpListener::bind(("127.0.0.1", guard::port()))?;
            listener.set_nonblocking(true)?;
            tauri::async_runtime::spawn(phone::resume());
            tauri::async_runtime::spawn(async move {
                match tokio::net::TcpListener::from_std(listener) {
                    Ok(listener) => { let _ = axum::serve(listener, router).await; }
                    Err(error) => eprintln!("{error}"),
                }
            });
            night::setup(app)?;
            apps::adopt();
            mini::start();
            updates::start();
            scheme::start();
            // Windows starts it again if it ever crashes.
            unsafe { let _ = RegisterApplicationRestart(None, RESTART_NO_PATCH | RESTART_NO_REBOOT); }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the companion could not start")
        .run(|app, event| {
            match event {
                // Closing a dim sheet or window must not end the program.
                tauri::RunEvent::ExitRequested { api, code: None, .. } => api.prevent_exit(),
                tauri::RunEvent::Exit => night::exit(app),
                _ => {}
            }
        });
}
