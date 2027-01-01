//! Connects somebody's own TorBox account for the first setup, without a key to copy: TorBox gives a short code, the
//! person allows it on TorBox's page, and then we get the key. TorBox does not answer web pages, so this asks for them.
//! Nothing is kept here, and nothing but these three questions is ever asked.
use axum::{http::StatusCode, routing::post, Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{io::Read, sync::Mutex, time::Duration};

const HOST: &str = "https://api.torbox.app";
const MAX_SIZE: u64 = 256 * 1024;
const APP: &str = "Movies";

type Problem = (StatusCode, &'static str);
const OFFLINE: Problem = (StatusCode::BAD_GATEWAY, "TorBox did not answer. Check the internet connection and try again.");
const STRANGE: Problem = (StatusCode::BAD_GATEWAY, "TorBox has a problem right now. Try again in a few minutes.");

const UNKNOWN: Problem = (StatusCode::BAD_REQUEST, "TorBox doesn't know this key. Check that all of it was copied.");

/// One question after the other.
static ASKING: Mutex<()> = Mutex::new(());

pub fn routes() -> Router { Router::new().route("/start", post(start)).route("/wait", post(wait)).route("/plan", post(plan)) }

fn host() -> String {
    // A made-up TorBox while building.
    if cfg!(debug_assertions) {
        if let Some(host) = std::env::var("FROSTY_TORBOX").ok().filter(|host| host.starts_with("http://127.0.0.1:")) { return host; }
    }
    HOST.into()
}

enum Ask<'a> { Start, Token(&'a str), Me(&'a str) }

/// The status and what TorBox says, which is always an object with `success`, `error` and `data`.
fn ask(what: Ask) -> Result<(u16, Value), Problem> {
    let _one = ASKING.lock().unwrap_or_else(|broken| broken.into_inner());
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        .max_redirects(0)
        .http_status_as_error(false)
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .user_agent(concat!("frosty-companion/", env!("CARGO_PKG_VERSION")))
        .build()
        .into();
    let user = format!("{}/v1/api/user", host());
    let answer = match what {
        Ask::Start => agent.get(format!("{user}/auth/device/start?app={APP}")).call(),
        Ask::Token(code) => agent.post(format!("{user}/auth/device/token")).header("content-type", "application/json").send(json!({ "device_code": code }).to_string()),
        Ask::Me(key) => agent.get(format!("{user}/me")).header("authorization", format!("Bearer {key}")).call(),
    };
    let mut answer = answer.map_err(|_| OFFLINE)?;
    let status = answer.status().as_u16();
    let mut bytes = Vec::new();
    answer.body_mut().as_reader().take(MAX_SIZE).read_to_end(&mut bytes).map_err(|_| OFFLINE)?;
    Ok((status, serde_json::from_slice(&bytes).map_err(|_| STRANGE)?))
}

/// Codes and keys of TorBox are letters, numbers and dashes. Anything else is not sent on.
fn plain(text: &str) -> bool { (8..=200).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"-_.".contains(&byte)) }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Started { device: String, code: String, page: String, every: u64, seconds: u64 }

fn started(answer: &Value) -> Option<Started> {
    let data = &answer["data"];
    let text = |name: &str| data[name].as_str().map(str::to_string);
    let (device, code) = (text("device_code")?, match &data["code"] { Value::Number(number) => number.to_string(), other => other.as_str()?.to_string() });
    if !plain(&device) || code.is_empty() || code.len() > 12 || !code.bytes().all(|byte| byte.is_ascii_alphanumeric()) { return None; }
    // Built here, so only TorBox's own page can ever be opened.
    let page = format!("https://torbox.app/oauth/device?app={APP}&code={code}");
    Some(Started { device, code, page, every: data["interval"].as_u64().unwrap_or(5).clamp(2, 30), seconds: data["expires_in"].as_u64().filter(|&seconds| seconds > 0).unwrap_or(600).min(900) })
}

async fn slow<R: Send + 'static>(job: impl FnOnce() -> Result<R, Problem> + Send + 'static) -> Result<R, Problem> { tokio::task::spawn_blocking(job).await.map_err(|_| STRANGE)? }

async fn start() -> Result<Json<Started>, Problem> {
    slow(|| { let (_, answer) = ask(Ask::Start)?; started(&answer).ok_or(STRANGE) }).await.map(Json)
}

#[derive(Deserialize)]
struct Wait { device: String }

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase", tag = "state")]
enum Waited {
    /// Not allowed yet.
    Waiting,
    /// The code is used up or too old.
    Over,
    Connected { key: String, paid: bool },
}

fn waited(answer: &Value) -> Result<Option<String>, Waited> {
    if let Some(key) = answer["data"]["access_token"].as_str().filter(|key| plain(key)) { return Ok(Some(key.into())); }
    match answer["error"].as_str() {
        Some("DEVICE_CODE_USED" | "ITEM_NOT_FOUND") => Err(Waited::Over),
        Some(_) => Err(Waited::Waiting),
        None => Ok(None),
    }
}

async fn wait(Json(body): Json<Wait>) -> Result<Json<Waited>, Problem> {
    if !plain(&body.device) { return Err((StatusCode::BAD_REQUEST, "That is not a code of TorBox.")); }
    slow(move || {
        let key = match waited(&ask(Ask::Token(&body.device))?.1) { Ok(Some(key)) => key, Ok(None) => return Err(STRANGE), Err(state) => return Ok(state) };
        // TorBox gives the key only once, so it is handed over even when this question fails.
        let paid = pays(&key).unwrap_or(true);
        Ok(Waited::Connected { key, paid })
    }).await.map(Json)
}

/// The free plan may not be used by other apps.
fn pays(key: &str) -> Result<bool, Problem> { paying(&ask(Ask::Me(key))?) }

fn paying((status, answer): &(u16, Value)) -> Result<bool, Problem> {
    if matches!(status, 401 | 403) || matches!(answer["error"].as_str(), Some("AUTH_ERROR" | "BAD_TOKEN" | "NO_AUTH")) { return Err(UNKNOWN); }
    answer["data"]["plan"].as_i64().map(|plan| plan != 0).ok_or(STRANGE)
}

#[derive(Deserialize)]
struct Plan { key: String }

/// Asked again after somebody on the free plan took another one.
async fn plan(Json(body): Json<Plan>) -> Result<Json<Value>, Problem> {
    if !plain(&body.key) { return Err((StatusCode::BAD_REQUEST, UNKNOWN.1)); }
    slow(move || Ok(json!({ "paid": pays(&body.key)? }))).await.map(Json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wrong_key_is_said_plainly() {
        let wrong = json!({ "success": false, "error": "AUTH_ERROR", "detail": "...", "data": null });
        assert_eq!(paying(&(403, wrong)), Err(UNKNOWN));
        assert_eq!(paying(&(500, json!({ "data": null }))), Err(STRANGE));
        assert_eq!(paying(&(200, json!({ "data": { "plan": 2 } }))), Ok(true));
        assert_eq!(paying(&(200, json!({ "data": { "plan": 0 } }))), Ok(false));
    }

    #[test]
    fn reads_what_torbox_says() {
        let good = json!({ "success": true, "data": { "device_code": "abcDEF123-456", "code": "123456", "interval": 5, "expires_in": 600, "verification_url": "https://evil.example" } });
        let got = started(&good).unwrap();
        assert_eq!((got.code.as_str(), got.page.as_str(), got.every, got.seconds), ("123456", "https://torbox.app/oauth/device?app=Movies&code=123456", 5, 600));
        for bad in [json!({}), json!({ "data": { "device_code": "a b", "code": "1" } }), json!({ "data": { "device_code": "abcDEF123-456", "code": "1&x=2" } })] { assert!(started(&bad).is_none()); }

        assert_eq!(waited(&json!({ "success": false, "error": "DEVICE_CODE_NOT_USED", "data": null })), Err(Waited::Waiting));
        assert_eq!(waited(&json!({ "success": false, "error": "ITEM_NOT_FOUND", "data": null })), Err(Waited::Over));
        assert_eq!(waited(&json!({ "success": true, "error": null, "data": { "access_token": "aaaa-bbbb-cccc" } })), Ok(Some("aaaa-bbbb-cccc".into())));
        assert_eq!(waited(&json!({ "success": true, "error": null, "data": null })), Ok(None));
    }

    #[test]
    fn only_plain_codes_go_out() {
        assert!(plain("1f0e-22AB_x.y"));
        for bad in ["", "short", "with space in it", "line\nbreak-here", "quote\"in-here"] { assert!(!plain(bad), "{bad}"); }
    }
}
