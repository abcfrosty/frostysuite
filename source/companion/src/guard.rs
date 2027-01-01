//! Who may talk to the companion. Any website open in a browser can send requests to this PC,
//! so only our own apps get through: the address must be this PC and the page must be one of ours.
use axum::{
    extract::Request,
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};

const PORT: u16 = 4795;

/// Test builds may run on another port beside the real one.
pub fn port() -> u16 {
    if cfg!(debug_assertions) {
        if let Some(port) = std::env::var("FROSTY_PORT").ok().and_then(|text| text.parse().ok()) { return port; }
    }
    PORT
}

/// Pages of ours, as the browser names them. 8099 is the version that is still being built.
const PAGES: [&str; 6] = [
    "http://127.0.0.1:4795", "http://localhost:4795",
    "http://127.0.0.1:8097", "http://localhost:8097",
    "http://127.0.0.1:8099", "http://localhost:8099",
];

fn text<'a>(headers: &'a HeaderMap, name: header::HeaderName) -> Option<&'a str> {
    headers.get(name)?.to_str().ok()
}

/// The one page another website may lead to. It only opens Movies, which then asks before anything happens.
pub const DOOR: &str = "/join";

fn allowed(method: &Method, path: &str, headers: &HeaderMap) -> bool {
    let fetch = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
    // A foreign name that points at this PC (DNS rebinding) shows up here.
    let here = text(headers, header::HOST).is_some_and(|host| host == format!("127.0.0.1:{}", port()) || host == format!("localhost:{}", port()));
    here && match text(headers, header::ORIGIN) {
        Some(origin) => PAGES.contains(&origin) || cfg!(debug_assertions) && origin == format!("http://127.0.0.1:{}", port()),
        // Pictures and typed addresses carry no origin. They can only read, and only from our own pages.
        None if method == Method::GET => match fetch("sec-fetch-site") {
            // A link on a friend's page: somebody clicked it, and it opens as a page of its own, not inside another.
            Some("cross-site") => path == DOOR && fetch("sec-fetch-user") == Some("?1") && fetch("sec-fetch-mode") == Some("navigate") && fetch("sec-fetch-dest") == Some("document"),
            _ => true,
        },
        None => false,
    }
}

pub async fn guard(request: Request, next: Next) -> Response {
    if !allowed(request.method(), request.uri().path(), request.headers()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let origin = request.headers().get(header::ORIGIN).cloned();
    let mut response = if request.method() == Method::OPTIONS { StatusCode::NO_CONTENT.into_response() } else { next.run(request).await };
    if let Some(origin) = origin {
        let headers = response.headers_mut();
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
        headers.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, POST, DELETE"));
        headers.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("content-type"));
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(method: Method, pairs: &[(&'static str, &str)]) -> bool { ask_for("/", method, pairs) }

    fn ask_for(path: &str, method: Method, pairs: &[(&'static str, &str)]) -> bool {
        let mut headers = HeaderMap::new();
        for (name, value) in pairs { headers.insert(*name, value.parse().unwrap()); }
        allowed(&method, path, &headers)
    }

    #[test]
    fn a_click_on_a_friends_page_only_reaches_the_door() {
        let click = [("host", "127.0.0.1:4795"), ("sec-fetch-site", "cross-site"), ("sec-fetch-mode", "navigate"), ("sec-fetch-dest", "document"), ("sec-fetch-user", "?1")];
        assert!(ask_for(DOOR, Method::GET, &click));
        for path in ["/", "/join/", "/join.js", "/apps/movies/join", "/night/state"] { assert!(!ask_for(path, Method::GET, &click), "{path}"); }
        assert!(!ask_for(DOOR, Method::POST, &click));
        // Without a click, or inside a frame.
        assert!(!ask_for(DOOR, Method::GET, &click[..4]));
        assert!(!ask_for(DOOR, Method::GET, &[click[0], click[1], click[2], ("sec-fetch-dest", "iframe"), click[4]]));
    }

    #[test]
    fn only_our_pages_get_in() {
        let host = ("host", "127.0.0.1:4795");
        assert!(ask(Method::POST, &[host, ("origin", "http://127.0.0.1:8099")]));
        assert!(ask(Method::GET, &[host]));
        assert!(!ask(Method::POST, &[host]));
        assert!(!ask(Method::POST, &[host, ("origin", "https://example.com")]));
        assert!(!ask(Method::GET, &[host, ("sec-fetch-site", "cross-site")]));
        assert!(!ask(Method::GET, &[("host", "evil.example:4795")]));
        assert!(!ask(Method::GET, &[]));
    }
}
