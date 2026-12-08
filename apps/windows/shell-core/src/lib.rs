//! Helpers shared by the Windows shell. No Tauri or Windows APIs here, so `cargo test` runs anywhere.

pub mod outlook_busy;

/// Percent-encodes a query value (RFC 3986 unreserved characters stay as they are).
pub fn encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

/// The quick-entry page for a server: `/add?close=1`, plus the page the user was looking at when known.
pub fn quick_entry_url(server: &str, url: Option<&str>, title: Option<&str>) -> String {
    let mut q = String::from("close=1");
    if let Some(u) = url.map(str::trim).filter(|u| !u.is_empty()) {
        q.push_str("&url=");
        q.push_str(&encode(u));
    }
    if let Some(t) = title.map(str::trim).filter(|t| !t.is_empty()) {
        q.push_str("&title=");
        q.push_str(&encode(t));
    }
    format!("{}/add?{}", server.trim_end_matches('/'), q)
}

/// Checks a server address typed on first run: http(s) only, no trailing slash, no path beyond `/`.
pub fn normalize_server(input: &str) -> Result<String, &'static str> {
    let s = input.trim().trim_end_matches('/');
    let rest = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))
        .ok_or("주소는 https:// 로 시작해야 합니다")?;
    if rest.is_empty() || rest.contains(char::is_whitespace) {
        return Err("서버 주소가 올바르지 않습니다");
    }
    Ok(s.to_string())
}

/// A browser window title without the trailing " - Google Chrome" / " - Microsoft Edge" (and Edge's profile part).
pub fn clean_title(title: &str) -> String {
    let t = title.trim();
    for sep in [" - Google Chrome", " - Microsoft\u{200b} Edge", " - Microsoft Edge", " - Chromium", " - Whale", " - Naver Whale"] {
        if let Some(i) = t.rfind(sep) {
            let head = &t[..i];
            // Edge: "Page - Profile 1 - Microsoft Edge" → keep only the page.
            return match head.rfind(" - Profile") { Some(j) => head[..j].to_string(), None => head.to_string() };
        }
    }
    t.to_string()
}

/// Adds a scheme to what a browser address bar shows ("example.com/a" → "https://example.com/a"); None for non-web pages.
pub fn address_bar_url(value: &str) -> Option<String> {
    let v = value.trim();
    if v.is_empty() || v.contains(char::is_whitespace) { return None; }
    if v.starts_with("http://") || v.starts_with("https://") { return Some(v.to_string()); }
    if v.contains("://") || v.starts_with("chrome") || v.starts_with("edge") || v.starts_with("about:") { return None; }
    if v.contains('.') { Some(format!("https://{v}")) } else { None }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quick_entry_url_encodes_url_and_title_and_adds_close_1() {
        assert_eq!(
            quick_entry_url("https://todo.example.com/", Some("https://a.b/c?d=1&e=2"), Some("보고서 & 회의")),
            "https://todo.example.com/add?close=1&url=https%3A%2F%2Fa.b%2Fc%3Fd%3D1%26e%3D2&title=%EB%B3%B4%EA%B3%A0%EC%84%9C%20%26%20%ED%9A%8C%EC%9D%98"
        );
        assert_eq!(quick_entry_url("https://t.example", None, Some("  ")), "https://t.example/add?close=1");
    }

    #[test]
    fn normalize_server_strips_trailing_slash_and_requires_http_s() {
        assert_eq!(normalize_server(" https://todo.example.com/ "), Ok("https://todo.example.com".into()));
        assert_eq!(normalize_server("http://192.168.0.2:8787"), Ok("http://192.168.0.2:8787".into()));
        assert!(normalize_server("todo.example.com").is_err());
        assert!(normalize_server("ftp://x").is_err());
        assert!(normalize_server("https://").is_err());
    }

    #[test]
    fn clean_title_drops_the_browser_suffix() {
        assert_eq!(clean_title("PR #12 · repo - Google Chrome"), "PR #12 · repo");
        assert_eq!(clean_title("메일 - Profile 1 - Microsoft\u{200b} Edge"), "메일");
        assert_eq!(clean_title("메모장"), "메모장");
    }

    #[test]
    fn address_bar_url_adds_https_and_skips_internal_pages() {
        assert_eq!(address_bar_url("github.com/a/b").as_deref(), Some("https://github.com/a/b"));
        assert_eq!(address_bar_url("https://x.y").as_deref(), Some("https://x.y"));
        assert_eq!(address_bar_url("chrome://settings"), None);
        assert_eq!(address_bar_url("검색어"), None);
    }
}
