//! Where the shell looks for a new version: always on the saved server, never where a file says.

/// The only installer the shell downloads.
pub const INSTALLER_PATH: &str = "/download/ddingz-windows-setup.exe";

const HTTPS_ONLY: &str = "https 서버에서만 업데이트합니다";
const BAD_INSTALLER: &str = "설치 파일 주소가 올바르지 않습니다";

fn https_server(server: &str) -> Result<&str, &'static str> {
    let s = server.trim().trim_end_matches('/');
    match s.strip_prefix("https://") {
        Some(host) if !host.is_empty() && !host.contains('/') => Ok(s),
        _ => Err(HTTPS_ONLY),
    }
}

/// The version file on the saved server. Only https servers are asked.
pub fn manifest_url(server: &str) -> Result<String, &'static str> {
    Ok(format!("{}/download/windows-latest.json", https_server(server)?))
}

/// The installer address on the saved server, keeping the query of the listed address (a cache-busting version).
/// The listed address must name exactly `INSTALLER_PATH`; its host is ignored.
pub fn installer_url(server: &str, listed: &str) -> Result<String, &'static str> {
    let server = https_server(server)?;
    let rest = listed.strip_prefix("https://").ok_or(BAD_INSTALLER)?;
    let rest = rest.split('#').next().unwrap_or("");
    let from = rest.find('/').ok_or(BAD_INSTALLER)?;
    let (path, query) = match rest[from..].split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (&rest[from..], None),
    };
    if path != INSTALLER_PATH {
        return Err(BAD_INSTALLER);
    }
    Ok(match query {
        Some(q) if !q.is_empty() => format!("{server}{INSTALLER_PATH}?{q}"),
        _ => format!("{server}{INSTALLER_PATH}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_only_for_https() {
        assert_eq!(manifest_url("https://t.example").unwrap(), "https://t.example/download/windows-latest.json");
        assert_eq!(manifest_url("https://t.example/").unwrap(), "https://t.example/download/windows-latest.json");
        assert!(manifest_url("http://t.example").is_err());
        assert!(manifest_url("https://").is_err());
        assert!(manifest_url("").is_err());
    }

    #[test]
    fn installer_moves_to_the_saved_server() {
        let l = "https://download.invalid/download/ddingz-windows-setup.exe?v=0.2.1";
        assert_eq!(installer_url("https://t.example", l).unwrap(), "https://t.example/download/ddingz-windows-setup.exe?v=0.2.1");
        assert_eq!(
            installer_url("https://t.example", "https://x.invalid/download/ddingz-windows-setup.exe").unwrap(),
            "https://t.example/download/ddingz-windows-setup.exe"
        );
    }

    #[test]
    fn installer_rejects_other_paths() {
        for bad in [
            "https://x.invalid/download/other.exe",
            "https://x.invalid/download/ddingz-windows-setup.exe/../evil.exe",
            "https://x.invalid/a/download/ddingz-windows-setup.exe",
            "https://x.invalid/download/%64dingz-windows-setup.exe",
            "ftp://x/download/ddingz-windows-setup.exe",
            "",
            "https://x.invalid",
        ] {
            assert!(installer_url("https://t.example", bad).is_err(), "{bad}");
        }
        assert!(installer_url("http://t.example", "https://x.invalid/download/ddingz-windows-setup.exe").is_err());
    }
}
