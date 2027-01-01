//! Small public feeds a web page may not read itself: the diary of a Letterboxd user name.
//! Only ever asks for exactly https://letterboxd.com/<name>/rss/, one at a time and not often.
use axum::{
    extract::Path,
    http::StatusCode,
    routing::get,
    Json, Router,
};
use std::{
    collections::HashMap,
    io::Read,
    sync::Mutex,
    time::{Duration, Instant},
};

const HOST: &str = "https://letterboxd.com";
const MAX_SIZE: u64 = 2 * 1024 * 1024;
/// The same diary is asked for again after this long at the earliest. Until then the last answer counts.
const FRESH: Duration = Duration::from_secs(10 * 60);
/// Between any two questions, whatever the names.
const PAUSE: Duration = Duration::from_secs(3);
const MAX_KEPT: usize = 8;

type Problem = (StatusCode, &'static str);

struct Memory {
    last: Option<Instant>,
    kept: HashMap<String, (Instant, String)>,
}

/// Held during the whole question, so there is never more than one on its way.
static MEMORY: Mutex<Option<Memory>> = Mutex::new(None);

pub fn routes() -> Router { Router::new().route("/letterboxd/{name}", get(letterboxd)) }

/// Letterboxd names are letters, numbers and underscores. Nothing else gets into the address.
fn user_name(text: &str) -> Option<String> {
    let fits = (2..=40).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_');
    fits.then(|| text.to_ascii_lowercase())
}

fn host() -> String {
    // A made-up feed while building.
    if cfg!(debug_assertions) {
        if let Ok(host) = std::env::var("FROSTY_FEED_HOST") {
            if host.starts_with("http://127.0.0.1:") { return host; }
        }
    }
    HOST.into()
}

fn fetch(name: &str) -> Result<String, Problem> {
    let offline = (StatusCode::BAD_GATEWAY, "Letterboxd did not answer. Check the internet connection and try again.");
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        // Never led anywhere else.
        .max_redirects(0)
        .http_status_as_error(false)
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .user_agent(concat!("frosty-companion/", env!("CARGO_PKG_VERSION")))
        .build()
        .into();
    let mut answer = agent.get(format!("{}/{name}/rss/", host())).call().map_err(|_| offline)?;
    match answer.status().as_u16() {
        200 => {}
        404 => return Err((StatusCode::NOT_FOUND, "Letterboxd knows nobody with this name.")),
        403 | 429 => return Err((StatusCode::SERVICE_UNAVAILABLE, "Letterboxd does not want to be asked right now. Try again later, or use the export file.")),
        _ => return Err((StatusCode::BAD_GATEWAY, "Letterboxd has no diary to read under this name.")),
    }
    let mut bytes = Vec::new();
    answer.body_mut().as_reader().take(MAX_SIZE + 1).read_to_end(&mut bytes).map_err(|_| offline)?;
    if bytes.len() as u64 > MAX_SIZE {
        return Err((StatusCode::BAD_GATEWAY, "This diary is too big to read."));
    }
    String::from_utf8(bytes).map_err(|_| (StatusCode::BAD_GATEWAY, "Letterboxd answered with something that is not a diary."))
}

fn read(name: &str) -> Result<String, Problem> {
    let mut guard = MEMORY.lock().unwrap_or_else(|broken| broken.into_inner());
    let memory = guard.get_or_insert_with(|| Memory { last: None, kept: HashMap::new() });
    memory.kept.retain(|_, (at, _)| at.elapsed() < FRESH);
    if let Some((_, feed)) = memory.kept.get(name) { return Ok(feed.clone()); }
    if let Some(rest) = memory.last.and_then(|last| PAUSE.checked_sub(last.elapsed())) {
        std::thread::sleep(rest);
    }
    let answer = fetch(name);
    memory.last = Some(Instant::now());
    let feed = answer?;
    if memory.kept.len() >= MAX_KEPT { memory.kept.clear(); }
    memory.kept.insert(name.into(), (Instant::now(), feed.clone()));
    Ok(feed)
}

async fn letterboxd(Path(name): Path<String>) -> Result<Json<serde_json::Value>, Problem> {
    let name = user_name(&name).ok_or((StatusCode::BAD_REQUEST, "A Letterboxd name has only letters, numbers and underscores."))?;
    let feed = tokio::task::spawn_blocking(move || read(&name)).await
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "The diary could not be read."))??;
    Ok(Json(serde_json::json!({ "feed": feed })))
}

#[cfg(test)]
mod tests {
    use super::user_name;

    #[test]
    fn only_names_get_into_the_address() {
        assert_eq!(user_name("Made_Up9").as_deref(), Some("made_up9"));
        for bad in ["", "a", "a/b", "..", "a b", "a?x=1", "a%2fb", "a.b", "a@b", "ünï", "a\nb", &"a".repeat(41)] {
            assert_eq!(user_name(bad), None, "{bad:?}");
        }
    }

    /// Only this part, for trying the app with a made-up diary:
    /// FROSTY_PORT=4871 FROSTY_FEED_HOST=http://127.0.0.1:8092 cargo test feeds_alone -- --ignored
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    #[ignore = "runs until it is stopped"]
    async fn feeds_alone() {
        let router = axum::Router::new()
            .route("/hello", axum::routing::get(|| async { axum::Json(serde_json::json!({ "name": "frosty-companion" })) }))
            .nest("/feeds", super::routes())
            .layer(axum::middleware::from_fn(crate::guard::guard));
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", crate::guard::port())).await.unwrap();
        axum::serve(listener, router).await.unwrap();
    }
}
