//! Busy placeholders in desktop Outlook, written by the Windows app instead of the server (no Graph consent needed).
//!
//! The web app computes what Outlook should hold (`Wanted`, the same list the server would write through Graph);
//! this module compares it with what the app wrote before (`Placeholders`, saved on the PC) and plans the Outlook
//! writes. It mirrors the server's `reconcileBusy`: a placeholder the user deleted in Outlook is never recreated,
//! and past busy time stays in Outlook.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// The Outlook user property (text) every placeholder carries, holding its `Wanted` key ("event:…", "block:…").
/// Reading Outlook directly, an item with this property is this app's own busy time, not a company event —
/// whatever its subject, and even if the map file on this PC is lost.
/// Written with `UserProperties.Add(THINGS_PROP, olText, false)`: not added to the folder's fields, so the
/// calendar views do not change.
pub const THINGS_PROP: &str = "ThingsKey";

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
    /// The item carries `THINGS_PROP`. Rows saved before tagging load as false and are rewritten once.
    #[serde(default)]
    pub tagged: bool,
}

pub type Placeholders = BTreeMap<String, Placeholder>;

/// One Outlook write.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Op {
    Create { key: String, start: String, end: String, end_ms: i64, subject: String },
    Update { key: String, id: String, start: String, end: String, end_ms: i64, subject: String },
    Delete { key: String, id: String },
}

/// What Outlook did for one op (same order as the ops).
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
            Some(r) if r.start != w.start || r.end != w.end || r.subject != subject || !r.tagged => ops.push(Op::Update {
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

/// Records what Outlook did. Ops without a result (the run stopped early) change nothing.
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
                    rows.insert(key.clone(), Placeholder { entry_id: id.clone(), start: start.clone(), end: end.clone(), end_ms: *end_ms, subject: subject.clone(), user_deleted: false, tagged: true });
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
                    r.tagged = true;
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

/// Milliseconds since 1970 for a UTC ISO time as the web app sends it ("2026-12-07T01:00:00Z", seconds optional).
pub fn parse_utc_ms(s: &str) -> Option<i64> {
    let s = s.trim().strip_suffix('Z')?;
    let (date, time) = s.split_once('T')?;
    let mut d = date.splitn(3, '-').map(|x| x.parse::<i64>().ok());
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let mut t = time.split(':');
    let h = t.next()?.parse::<i64>().ok()?;
    let min = t.next()?.parse::<i64>().ok()?;
    let sec = t.next().map(|x| x.split('.').next().unwrap_or("0").parse::<i64>().ok()).unwrap_or(Some(0))?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&day) || h > 23 || min > 59 || sec > 60 {
        return None;
    }
    // Days from civil (Howard Hinnant's algorithm).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 24 + h) * 60 + min) * 60_000 + sec * 1000)
}

/// An OLE Automation date (days since 1899-12-30) for Outlook's StartUTC/EndUTC.
pub fn ole_date(ms: i64) -> f64 {
    ms as f64 / 86_400_000.0 + 25_569.0
}

/// Epoch milliseconds for an OLE Automation date read back from Outlook (rounded to the second).
pub fn ms_from_ole(ole: f64) -> i64 {
    (((ole - 25_569.0) * 86_400.0).round() as i64) * 1000
}

/// A company event read from desktop Outlook, as the server takes it (times in epoch ms).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopEvent {
    /// GlobalAppointmentID (the same id published calendars use as UID), else EntryID.
    pub uid: String,
    pub title: String,
    pub start: i64,
    pub end: i64,
    pub all_day: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
}

/// Outlook's Restrict filter for items overlapping [from, to_exclusive) (local dates "YYYY-MM-DD").
/// ISO date text is read the same way under every Windows locale.
pub fn restrict_filter(from: &str, to_exclusive: &str) -> Option<String> {
    let ok = |d: &str| d.len() == 10 && d.as_bytes().iter().enumerate().all(|(i, b)| if i == 4 || i == 7 { *b == b'-' } else { b.is_ascii_digit() });
    (ok(from) && ok(to_exclusive)).then(|| format!("[Start] < '{to_exclusive} 00:00' AND [End] > '{from} 00:00'"))
}

/// One calendar item as read from Outlook: its EntryID, its `THINGS_PROP` value if it has one, and the event.
#[derive(Debug, Clone, PartialEq)]
pub struct ReadItem {
    pub entry_id: String,
    pub things_key: Option<String>,
    pub event: DesktopEvent,
}

/// Drops this app's own placeholders and repeated rows (same event and start). An item is ours when it carries
/// `THINGS_PROP` (whatever its subject, even with the map file lost) or its EntryID is in the map.
pub fn clean_events(items: Vec<ReadItem>, own_entry_ids: &std::collections::BTreeSet<String>) -> Vec<DesktopEvent> {
    let mut seen = std::collections::BTreeSet::new();
    items
        .into_iter()
        .filter(|it| !it.things_key.as_deref().is_some_and(|k| !k.trim().is_empty()) && !own_entry_ids.contains(&it.entry_id))
        .map(|it| it.event)
        .filter(|e| seen.insert((e.uid.clone(), e.start)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(key: &str, start: &str, end: &str, end_ms: i64) -> Wanted {
        Wanted { key: key.into(), start: start.into(), end: end.into(), end_ms }
    }
    fn row(id: &str, start: &str, end: &str, end_ms: i64) -> Placeholder {
        Placeholder { entry_id: id.into(), start: start.into(), end: end.into(), end_ms, subject: "바쁨".into(), user_deleted: false, tagged: true }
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
    fn utc_iso_times_become_epoch_ms_and_ole_dates() {
        assert_eq!(parse_utc_ms("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_utc_ms("2026-12-07T01:00:00Z"), Some(1_796_605_200_000));
        assert_eq!(parse_utc_ms("2024-02-29T23:59:59.5Z"), Some(1_709_251_199_000));
        assert_eq!(parse_utc_ms("2026-12-07T01:00Z"), Some(1_796_605_200_000));
        assert_eq!(parse_utc_ms("2026-12-07T01:00:00+09:00"), None);
        assert_eq!(parse_utc_ms("2026-13-07T01:00:00Z"), None);
        assert_eq!(ole_date(0), 25_569.0);
        // 2026-12-07 01:00 UTC is OLE day 46363 + 1/24.
        assert!((ole_date(1_796_605_200_000) - (46_363.0 + 1.0 / 24.0)).abs() < 1e-9);
    }

    #[test]
    fn ole_dates_read_back_as_epoch_ms() {
        assert_eq!(ms_from_ole(25_569.0), 0);
        assert_eq!(ms_from_ole(ole_date(1_796_605_200_000)), 1_796_605_200_000);
        assert_eq!(ms_from_ole(46_363.0 + 1.0 / 24.0 + 0.4 / 86_400.0), 1_796_605_200_000);
    }

    #[test]
    fn restrict_filter_takes_only_plain_dates() {
        assert_eq!(restrict_filter("2026-12-01", "2027-02-07").as_deref(), Some("[Start] < '2027-02-07 00:00' AND [End] > '2026-12-01 00:00'"));
        assert_eq!(restrict_filter("2026-12-01' OR '1", "2027-02-07"), None);
        assert_eq!(restrict_filter("2026/12/01", "2027-02-07"), None);
    }

    #[test]
    fn own_placeholders_and_repeats_are_dropped_from_read_events() {
        let ev = |uid: &str, start: i64| DesktopEvent { uid: uid.into(), title: "회의".into(), start, end: start + 1, all_day: false, location: None };
        let own = ["OURS".to_string()].into_iter().collect();
        let it = |id: &str, e: DesktopEvent| ReadItem { entry_id: id.into(), things_key: None, event: e };
        let out = clean_events(vec![it("E1", ev("A", 1)), it("OURS", ev("B", 1)), it("E1", ev("A", 1)), it("E1", ev("A", 2))], &own);
        assert_eq!(out.iter().map(|e| (e.uid.as_str(), e.start)).collect::<Vec<_>>(), [("A", 1), ("A", 2)]);
        assert_eq!(serde_json_like(&out[0]), r#"{"uid":"A","title":"회의","start":1,"end":2,"allDay":false}"#);
    }

    fn serde_json_like(e: &DesktopEvent) -> String {
        serde_json::to_string(e).unwrap()
    }

    #[test]
    fn placeholders_written_before_tagging_are_rewritten_once_to_carry_the_things_key() {
        let mut rows = Placeholders::new();
        rows.insert("event:old".into(), Placeholder { tagged: false, ..row("E1", "s", "e", NOW + DAY) });
        rows.insert("event:done".into(), Placeholder { tagged: false, user_deleted: true, ..row("E2", "s", "e", NOW + DAY) });
        let wanted = [w("event:old", "s", "e", NOW + DAY), w("event:done", "s", "e", NOW + DAY)];
        let (ops, forget) = plan(&rows, &wanted, "바쁨", NOW);
        // Only the live one is touched; one the user deleted stays deleted.
        assert!(matches!(&ops[..], [Op::Update { key, id, .. }] if key == "event:old" && id == "E1"));
        apply(&mut rows, &ops, &[OpResult { ok: true, id: Some("E1".into()), ..Default::default() }], &forget);
        assert!(rows["event:old"].tagged);
        assert_eq!(plan(&rows, &wanted, "바쁨", NOW).0, vec![]);
    }

    #[test]
    fn rows_saved_by_older_versions_load_as_untagged_and_new_ones_as_tagged() {
        let old: Placeholder = serde_json::from_str(r#"{"entryId":"E1","start":"s","end":"e","endMs":5,"subject":"바쁨"}"#).unwrap();
        assert!(!old.tagged);
        let mut rows = Placeholders::new();
        let (ops, forget) = plan(&rows, &[w("event:a", "s", "e", NOW + DAY)], "바쁨", NOW);
        apply(&mut rows, &ops, &[OpResult { ok: true, id: Some("E9".into()), ..Default::default() }], &forget);
        assert!(rows["event:a"].tagged);
    }

    #[test]
    fn items_carrying_the_things_key_are_dropped_even_when_the_map_does_not_know_them() {
        let ev = |uid: &str, title: &str| DesktopEvent { uid: uid.into(), title: title.into(), start: 1, end: 2, all_day: false, location: None };
        let it = |id: &str, key: Option<&str>, e: DesktopEvent| ReadItem { entry_id: id.into(), things_key: key.map(Into::into), event: e };
        let own = std::collections::BTreeSet::new(); // map file lost, or written from another PC
        let out = clean_events(
            vec![
                it("E1", Some("event:a"), ev("A", "바쁨")),
                it("E2", Some("block:b"), ev("B", "외근")), // subject changed by hand: still ours
                it("E3", Some(""), ev("C", "회의")),         // an empty value marks nothing
                it("E4", None, ev("D", "바쁨")),             // a company "바쁨" stays
            ],
            &own,
        );
        assert_eq!(out.iter().map(|e| e.uid.as_str()).collect::<Vec<_>>(), ["C", "D"]);
        assert_eq!(THINGS_PROP, "ThingsKey");
    }

    #[test]
    fn duplicate_wanted_keys_are_written_once() {
        let rows = Placeholders::new();
        let (ops, _) = plan(&rows, &[w("event:a", "s", "e", NOW + DAY), w("event:a", "s", "e", NOW + DAY)], "바쁨", NOW);
        assert_eq!(ops.len(), 1);
    }
}
