//! Busy placeholders in desktop Outlook, written by the Windows app instead of the server (no Graph consent needed).
//!
//! The web app computes what Outlook should hold (`Wanted`, the same list the server would write through Graph);
//! this module compares it with what the app wrote before (`Placeholders`, saved on the PC) and plans the Outlook
//! writes. It mirrors the server's `reconcileBusy`: a placeholder the user deleted in Outlook is never recreated,
//! and past busy time stays in Outlook.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Rows whose busy time ended this long ago are forgotten (beyond the import window).
pub const FORGET_AFTER_MS: i64 = 8 * 24 * 3600_000;

/// One busy slot Outlook should hold. `start`/`end` are UTC ISO strings ("2026-12-07T01:00:00Z").
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wanted {
    pub key: String,
    pub start: String,
    pub end: String,
    pub end_ms: i64,
}

/// A placeholder this app wrote into Outlook, by its Outlook EntryID.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Placeholder {
    pub entry_id: String,
    pub start: String,
    pub end: String,
    pub end_ms: i64,
    pub subject: String,
    #[serde(default)]
    pub user_deleted: bool,
}

pub type Placeholders = BTreeMap<String, Placeholder>;

/// One Outlook write, as the PowerShell script reads it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Op {
    Create { key: String, start: String, end: String, end_ms: i64, subject: String },
    Update { key: String, id: String, start: String, end: String, end_ms: i64, subject: String },
    Delete { key: String, id: String },
}

/// What the script did for one op (same order as the ops).
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
pub struct OpResult {
    #[serde(default)]
    pub ok: bool,
    #[serde(default)]
    pub id: Option<String>,
    /// The item is gone from the calendar (deleted by the user, or in Deleted Items).
    #[serde(default)]
    pub gone: bool,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Report {
    pub created: u32,
    pub updated: u32,
    pub deleted: u32,
    pub error: Option<String>,
}

/// The writes that make Outlook match `wanted`, plus rows to forget without touching Outlook.
pub fn plan(rows: &Placeholders, wanted: &[Wanted], subject: &str, now_ms: i64) -> (Vec<Op>, Vec<String>) {
    let mut ops = Vec::new();
    let mut forget = Vec::new();
    let mut left: BTreeMap<&str, &Placeholder> = rows.iter().map(|(k, v)| (k.as_str(), v)).collect();
    let mut seen = std::collections::BTreeSet::new();
    for w in wanted {
        if !seen.insert(w.key.as_str()) {
            continue;
        }
        let row = left.remove(w.key.as_str());
        match row {
            Some(r) if r.user_deleted => {}
            None => ops.push(Op::Create { key: w.key.clone(), start: w.start.clone(), end: w.end.clone(), end_ms: w.end_ms, subject: subject.into() }),
            Some(r) if r.start != w.start || r.end != w.end || r.subject != subject => ops.push(Op::Update {
                key: w.key.clone(),
                id: r.entry_id.clone(),
                start: w.start.clone(),
                end: w.end.clone(),
                end_ms: w.end_ms,
                subject: subject.into(),
            }),
            Some(_) => {}
        }
    }
    for (key, r) in left {
        if r.end_ms < now_ms {
            // Past busy time stays in Outlook; forget the row once it is beyond the import window.
            if r.end_ms < now_ms - FORGET_AFTER_MS {
                forget.push(key.to_string());
            }
        } else if r.user_deleted {
            forget.push(key.to_string());
        } else {
            ops.push(Op::Delete { key: key.to_string(), id: r.entry_id.clone() });
        }
    }
    (ops, forget)
}

/// Records what the script did. Ops without a result (the script stopped early) change nothing.
pub fn apply(rows: &mut Placeholders, ops: &[Op], results: &[OpResult], forget: &[String]) -> Report {
    let mut rep = Report::default();
    for k in forget {
        rows.remove(k);
    }
    for (op, res) in ops.iter().zip(results) {
        if let Some(e) = &res.error {
            rep.error.get_or_insert_with(|| e.clone());
            continue;
        }
        match op {
            Op::Create { key, start, end, end_ms, subject } => {
                if let (true, Some(id)) = (res.ok, &res.id) {
                    rows.insert(key.clone(), Placeholder { entry_id: id.clone(), start: start.clone(), end: end.clone(), end_ms: *end_ms, subject: subject.clone(), user_deleted: false });
                    rep.created += 1;
                }
            }
            Op::Update { key, start, end, end_ms, subject, .. } => {
                let Some(r) = rows.get_mut(key) else { continue };
                if res.gone {
                    r.user_deleted = true;
                } else if res.ok {
                    if let Some(id) = &res.id {
                        r.entry_id = id.clone();
                    }
                    r.start = start.clone();
                    r.end = end.clone();
                    r.end_ms = *end_ms;
                    r.subject = subject.clone();
                    rep.updated += 1;
                }
            }
            Op::Delete { key, .. } => {
                if res.ok || res.gone {
                    rows.remove(key);
                    if res.ok {
                        rep.deleted += 1;
                    }
                }
            }
        }
    }
    if results.len() < ops.len() && rep.error.is_none() {
        rep.error = Some("Outlook 쓰기가 중간에 멈췄습니다".into());
    }
    rep
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                out.push(B64[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

pub fn unbase64(s: &str) -> Option<Vec<u8>> {
    let s = s.trim().trim_end_matches('=');
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for ch in s.bytes() {
        let v = B64.iter().position(|&b| b == ch)? as u32;
        acc = acc << 6 | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits & 0xFF) as u8);
        }
    }
    Some(out)
}

/// `powershell -EncodedCommand` takes the script as base64 of UTF-16LE.
pub fn encoded_command(script: &str) -> String {
    base64(&script.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>())
}

/// The script's stdin: the ops as base64 UTF-8 JSON (keeps Korean text safe from console code pages).
pub fn script_input(ops: &[Op]) -> String {
    base64(serde_json::to_string(ops).expect("ops serialize").as_bytes())
}

/// The script's stdout: base64 UTF-8 JSON array of results.
pub fn parse_output(stdout: &str) -> Result<Vec<OpResult>, String> {
    let bytes = unbase64(stdout).ok_or("Outlook 스크립트의 응답을 읽지 못했습니다")?;
    serde_json::from_slice(&bytes).map_err(|e| format!("Outlook 스크립트의 응답을 읽지 못했습니다: {e}"))
}

/// Writes the ops into the default calendar of desktop (classic) Outlook through its COM object model.
/// Placeholders are private, busy, without reminder, body or location.
pub const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 emits a JSON array as one object: @(... | ConvertFrom-Json) would nest it, so each "op"
# would be the whole array. Parse first, then make it an array.
$parsed = ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())))
$ops = @($parsed)
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace('MAPI')
$cal = $ns.GetDefaultFolder(9)
$trash = $ns.GetDefaultFolder(3).EntryID
$inv = [Globalization.CultureInfo]::InvariantCulture
$utc = [Globalization.DateTimeStyles]::AdjustToUniversal -bor [Globalization.DateTimeStyles]::AssumeUniversal
function Find-Item($id) {
  try { $it = $ns.GetItemFromID($id) } catch { return $null }
  if ($it.Parent.EntryID -eq $trash) { return $null }
  return $it
}
function Set-Busy($it, $op) {
  $it.Subject = $op.subject
  $it.StartUTC = [datetime]::Parse($op.start, $inv, $utc)
  $it.EndUTC = [datetime]::Parse($op.end, $inv, $utc)
  $it.BusyStatus = 2
  $it.Sensitivity = 2
  $it.ReminderSet = $false
  $it.Save()
}
$out = New-Object System.Collections.ArrayList
foreach ($op in $ops) {
  try {
    if ($op.op -eq 'create') {
      $it = $cal.Items.Add(1); Set-Busy $it $op
      [void]$out.Add(@{ ok = $true; id = $it.EntryID })
    } elseif ($op.op -eq 'update') {
      $it = Find-Item $op.id
      if ($null -eq $it) { [void]$out.Add(@{ gone = $true }) } else { Set-Busy $it $op; [void]$out.Add(@{ ok = $true; id = $it.EntryID }) }
    } else {
      $it = Find-Item $op.id
      if ($null -eq $it) { [void]$out.Add(@{ gone = $true }) } else { $it.Delete(); [void]$out.Add(@{ ok = $true }) }
    }
  } catch { [void]$out.Add(@{ error = "$($_.Exception.Message) (줄 $($_.InvocationInfo.ScriptLineNumber))" }) }
}
$json = ConvertTo-Json -InputObject @($out) -Compress -Depth 3
[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
"#;

#[cfg(test)]
mod tests {
    use super::*;

    fn w(key: &str, start: &str, end: &str, end_ms: i64) -> Wanted {
        Wanted { key: key.into(), start: start.into(), end: end.into(), end_ms }
    }
    fn row(id: &str, start: &str, end: &str, end_ms: i64) -> Placeholder {
        Placeholder { entry_id: id.into(), start: start.into(), end: end.into(), end_ms, subject: "바쁨".into(), user_deleted: false }
    }
    const NOW: i64 = 1_000_000_000_000;
    const DAY: i64 = 24 * 3600_000;

    #[test]
    fn creates_missing_moves_changed_deletes_unwanted_and_keeps_unchanged() {
        let mut rows = Placeholders::new();
        rows.insert("event:same".into(), row("E1", "s1", "e1", NOW + DAY));
        rows.insert("event:moved".into(), row("E2", "s2", "e2", NOW + DAY));
        rows.insert("event:gone".into(), row("E3", "s3", "e3", NOW + DAY));
        let wanted = [w("event:same", "s1", "e1", NOW + DAY), w("event:moved", "s9", "e9", NOW + 2 * DAY), w("event:new", "s4", "e4", NOW + DAY)];
        let (ops, forget) = plan(&rows, &wanted, "바쁨", NOW);
        assert_eq!(
            ops,
            vec![
                Op::Update { key: "event:moved".into(), id: "E2".into(), start: "s9".into(), end: "e9".into(), end_ms: NOW + 2 * DAY, subject: "바쁨".into() },
                Op::Create { key: "event:new".into(), start: "s4".into(), end: "e4".into(), end_ms: NOW + DAY, subject: "바쁨".into() },
                Op::Delete { key: "event:gone".into(), id: "E3".into() },
            ]
        );
        assert!(forget.is_empty());
        let rep = apply(&mut rows, &ops, &[OpResult { ok: true, id: Some("E2".into()), ..Default::default() }, OpResult { ok: true, id: Some("E4".into()), ..Default::default() }, OpResult { ok: true, ..Default::default() }], &forget);
        assert_eq!((rep.created, rep.updated, rep.deleted, rep.error), (1, 1, 1, None));
        assert_eq!(rows.keys().collect::<Vec<_>>(), ["event:moved", "event:new", "event:same"]);
        assert_eq!(rows["event:moved"].start, "s9");
        assert_eq!(rows["event:new"].entry_id, "E4");
        // Nothing left to do on the next run.
        assert_eq!(plan(&rows, &wanted, "바쁨", NOW).0, vec![]);
    }

    #[test]
    fn a_placeholder_the_user_deleted_is_remembered_and_never_recreated() {
        let mut rows = Placeholders::new();
        rows.insert("event:a".into(), row("E1", "s1", "e1", NOW + DAY));
        let moved = [w("event:a", "s2", "e2", NOW + DAY)];
        let (ops, forget) = plan(&rows, &moved, "바쁨", NOW);
        apply(&mut rows, &ops, &[OpResult { gone: true, ..Default::default() }], &forget);
        assert!(rows["event:a"].user_deleted);
        assert_eq!(plan(&rows, &[w("event:a", "s3", "e3", NOW + DAY)], "바쁨", NOW).0, vec![]);
        // No longer wanted: forgotten without touching Outlook.
        let (ops, forget) = plan(&rows, &[], "바쁨", NOW);
        assert_eq!((ops, forget), (vec![], vec!["event:a".to_string()]));
    }

    #[test]
    fn past_busy_time_stays_in_outlook_and_is_forgotten_after_the_import_window() {
        let mut rows = Placeholders::new();
        rows.insert("event:yesterday".into(), row("E1", "s", "e", NOW - DAY));
        rows.insert("event:old".into(), row("E2", "s", "e", NOW - 9 * DAY));
        let (ops, forget) = plan(&rows, &[], "바쁨", NOW);
        assert_eq!(ops, vec![]);
        assert_eq!(forget, vec!["event:old".to_string()]);
    }

    #[test]
    fn a_new_subject_rewrites_every_placeholder() {
        let mut rows = Placeholders::new();
        rows.insert("block:b".into(), row("E1", "s", "e", NOW + DAY));
        let (ops, _) = plan(&rows, &[w("block:b", "s", "e", NOW + DAY)], "외근", NOW);
        assert!(matches!(&ops[..], [Op::Update { subject, .. }] if subject == "외근"));
    }

    #[test]
    fn errors_change_nothing_and_are_reported() {
        let mut rows = Placeholders::new();
        let (ops, forget) = plan(&rows, &[w("event:a", "s", "e", NOW + DAY), w("event:b", "s", "e", NOW + DAY)], "바쁨", NOW);
        let rep = apply(&mut rows, &ops, &[OpResult { error: Some("거부됨".into()), ..Default::default() }], &forget);
        assert_eq!(rep.error.as_deref(), Some("거부됨"));
        assert!(rows.is_empty());
        let rep = apply(&mut rows, &ops, &[], &forget);
        assert_eq!(rep.error.as_deref(), Some("Outlook 쓰기가 중간에 멈췄습니다"));
    }

    #[test]
    fn ops_serialize_for_the_script_and_results_round_trip_through_base64() {
        let op = Op::Create { key: "event:a".into(), start: "2026-12-07T01:00:00Z".into(), end: "2026-12-07T02:00:00Z".into(), end_ms: 5, subject: "바쁨".into() };
        let json = String::from_utf8(unbase64(&script_input(&[op])).unwrap()).unwrap();
        assert_eq!(json, r#"[{"op":"create","key":"event:a","start":"2026-12-07T01:00:00Z","end":"2026-12-07T02:00:00Z","end_ms":5,"subject":"바쁨"}]"#);
        let out = base64(r#"[{"ok":true,"id":"AB12"},{"gone":true},{"error":"권한 없음"}]"#.as_bytes());
        let res = parse_output(&out).unwrap();
        assert_eq!(res[0], OpResult { ok: true, id: Some("AB12".into()), ..Default::default() });
        assert!(res[1].gone);
        assert_eq!(res[2].error.as_deref(), Some("권한 없음"));
        assert!(parse_output("not base64!").is_err());
    }

    #[test]
    fn base64_matches_known_values_and_encoded_command_is_utf16le() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(unbase64("Zm8=").unwrap(), b"fo");
        assert_eq!(encoded_command("ab"), "YQBiAA==");
    }

    #[test]
    fn the_script_does_not_nest_the_parsed_ops_array() {
        // PowerShell 5.1: @(json | ConvertFrom-Json) is a one-element array holding the whole ops array.
        assert!(!SCRIPT.contains("@([Text.Encoding]"));
        assert!(SCRIPT.contains("$ops = @($parsed)"));
    }

    #[test]
    fn duplicate_wanted_keys_are_written_once() {
        let rows = Placeholders::new();
        let (ops, _) = plan(&rows, &[w("event:a", "s", "e", NOW + DAY), w("event:a", "s", "e", NOW + DAY)], "바쁨", NOW);
        assert_eq!(ops.len(), 1);
    }
}
