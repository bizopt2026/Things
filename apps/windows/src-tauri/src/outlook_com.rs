//! Desktop (classic) Outlook through its COM object model, called directly from the app (late-bound IDispatch).
//! No helper process is started. Each run uses its own single-threaded apartment on a fresh thread.

use std::collections::BTreeSet;

use shell_core::outlook_busy::{DesktopEvent, Op, OpResult};

#[cfg(not(windows))]
pub fn run(_ops: &[Op]) -> Result<Vec<OpResult>, String> {
    Err("Outlook 쓰기는 Windows에서만 됩니다".into())
}

#[cfg(not(windows))]
pub fn read(_filter: &str, _own: &BTreeSet<String>) -> Result<Vec<DesktopEvent>, String> {
    Err("Outlook 읽기는 Windows에서만 됩니다".into())
}

#[cfg(not(windows))]
pub fn selected_mail() -> Option<(String, String)> {
    None
}

#[cfg(not(windows))]
pub fn open_mail(_entry_id: &str) -> Result<(), String> {
    Err("Outlook 메일은 Windows에서만 열 수 있습니다".into())
}

/// The mail in front in desktop Outlook as (EntryID, subject): the open mail window's item, or the first selected
/// item in the main window. None if it is not a mail or anything fails. Blocks on COM; call it on a helper thread.
#[cfg(windows)]
pub fn selected_mail() -> Option<(String, String)> {
    imp::selected_mail()
}

/// Opens the mail with this EntryID in desktop Outlook. Only strict hex ids (see `shell_core::parse_mail_link`)
/// are accepted. Blocks on COM; call it off the UI thread.
#[cfg(windows)]
pub fn open_mail(entry_id: &str) -> Result<(), String> {
    if shell_core::mail_link(entry_id).is_none() {
        return Err("메일 링크가 올바르지 않습니다".into());
    }
    imp::open_mail(entry_id)
}

/// Company events in the default calendar matching `filter` (an Items.Restrict filter), recurrences expanded.
#[cfg(windows)]
pub fn read(filter: &str, own: &BTreeSet<String>) -> Result<Vec<DesktopEvent>, String> {
    let (filter, own) = (filter.to_string(), own.clone());
    std::thread::spawn(move || imp::read(&filter, &own)).join().map_err(|_| "Outlook 작업이 중단되었습니다".to_string())?
}

#[cfg(windows)]
pub fn run(ops: &[Op]) -> Result<Vec<OpResult>, String> {
    let ops = ops.to_vec();
    std::thread::spawn(move || imp::run(&ops)).join().map_err(|_| "Outlook 작업이 중단되었습니다".to_string())?
}

#[cfg(windows)]
mod imp {
    use std::mem::ManuallyDrop;

    use std::collections::BTreeSet;

    use shell_core::outlook_busy::{clean_events, ms_from_ole, ole_date, parse_utc_ms, DesktopEvent, Op, OpResult, ReadItem, THINGS_PROP};
    use windows::core::{w, BSTR, GUID, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{DISP_E_EXCEPTION, VARIANT_FALSE, VARIANT_TRUE};
    use windows::Win32::System::Com::{
        CLSIDFromProgID, CoCreateInstance, CoInitializeEx, CoUninitialize, IDispatch, CLSCTX_LOCAL_SERVER, COINIT_APARTMENTTHREADED,
        DISPATCH_FLAGS, DISPATCH_METHOD, DISPATCH_PROPERTYGET, DISPATCH_PROPERTYPUT, DISPPARAMS, EXCEPINFO,
    };
    use windows::Win32::System::Ole::DISPID_PROPERTYPUT;
    use windows::Win32::System::Variant::{VariantClear, VARENUM, VARIANT, VT_BOOL, VT_BSTR, VT_DATE, VT_DISPATCH, VT_I4};

    const LOCALE_USER_DEFAULT: u32 = 0x0400;
    const OL_FOLDER_CALENDAR: i32 = 9;
    const OL_FOLDER_DELETED_ITEMS: i32 = 3;
    const OL_APPOINTMENT_ITEM: i32 = 1;
    const OL_BUSY: i32 = 2;
    const OL_PRIVATE: i32 = 2;
    const OL_TEXT: i32 = 1;
    const OL_APPOINTMENT_CLASS: i32 = 26;
    const OL_MEETING_CANCELED: i32 = 5;
    const OL_MEETING_RECEIVED_AND_CANCELED: i32 = 7;
    const OL_MAIL_CLASS: i32 = 43;
    const OL_INSPECTOR_CLASS: i32 = 35;
    /// Enough for two months of a busy calendar; stops a runaway recurrence.
    const READ_LIMIT: usize = 5000;

    /// An owned VARIANT, cleared on drop. Same layout as VARIANT, so a slice of these is a VARIANT array.
    #[repr(transparent)]
    struct Var(VARIANT);
    impl Drop for Var {
        fn drop(&mut self) {
            unsafe {
                let _ = VariantClear(&mut self.0);
            }
        }
    }
    impl Var {
        fn empty() -> Self {
            Var(VARIANT::default())
        }
        fn vt(&self) -> VARENUM {
            unsafe { self.0.Anonymous.Anonymous.vt }
        }
        fn with(vt: VARENUM, fill: impl FnOnce(&mut windows::Win32::System::Variant::VARIANT_0_0_0)) -> Self {
            let mut v = VARIANT::default();
            unsafe {
                let inner = &mut *v.Anonymous.Anonymous;
                inner.vt = vt;
                fill(&mut inner.Anonymous);
            }
            Var(v)
        }
        fn i4(n: i32) -> Self {
            Self::with(VT_I4, |u| u.lVal = n)
        }
        fn boolean(b: bool) -> Self {
            Self::with(VT_BOOL, |u| u.boolVal = if b { VARIANT_TRUE } else { VARIANT_FALSE })
        }
        fn date(ole: f64) -> Self {
            Self::with(VT_DATE, |u| u.date = ole)
        }
        fn bstr(s: &str) -> Self {
            Self::with(VT_BSTR, |u| u.bstrVal = ManuallyDrop::new(BSTR::from(s)))
        }
        fn string(&self) -> Option<String> {
            (self.vt() == VT_BSTR).then(|| unsafe { self.0.Anonymous.Anonymous.Anonymous.bstrVal.to_string() })
        }
        fn f64(&self) -> Option<f64> {
            (self.vt() == VT_DATE).then(|| unsafe { self.0.Anonymous.Anonymous.Anonymous.date })
        }
        fn int(&self) -> Option<i32> {
            (self.vt() == VT_I4).then(|| unsafe { self.0.Anonymous.Anonymous.Anonymous.lVal })
        }
        fn truthy(&self) -> bool {
            self.vt() == VT_BOOL && unsafe { self.0.Anonymous.Anonymous.Anonymous.boolVal } != VARIANT_FALSE
        }
        fn object(&self) -> Option<Obj> {
            if self.vt() != VT_DISPATCH {
                return None;
            }
            unsafe { (*self.0.Anonymous.Anonymous.Anonymous.pdispVal).clone() }.map(Obj)
        }
    }

    /// A late-bound COM object.
    struct Obj(IDispatch);
    impl Obj {
        fn invoke(&self, name: &str, flags: DISPATCH_FLAGS, mut args: Vec<Var>) -> Result<Var, String> {
            let wide = HSTRING::from(name);
            let names = [PCWSTR(wide.as_ptr())];
            let mut id = 0i32;
            unsafe { self.0.GetIDsOfNames(&GUID::zeroed(), names.as_ptr(), 1, LOCALE_USER_DEFAULT, &mut id) }
                .map_err(|e| format!("{name}: {}", e.message()))?;
            args.reverse(); // IDispatch takes arguments last to first
            let put = flags == DISPATCH_PROPERTYPUT;
            let mut named = DISPID_PROPERTYPUT;
            let params = DISPPARAMS {
                rgvarg: if args.is_empty() { std::ptr::null_mut() } else { args.as_mut_ptr().cast() },
                rgdispidNamedArgs: if put { &mut named } else { std::ptr::null_mut() },
                cArgs: args.len() as u32,
                cNamedArgs: u32::from(put),
            };
            let mut result = Var::empty();
            let mut exc = EXCEPINFO::default();
            let mut arg_err = 0u32;
            let r = unsafe { self.0.Invoke(id, &GUID::zeroed(), LOCALE_USER_DEFAULT, flags, &params, Some(&mut result.0), Some(&mut exc), Some(&mut arg_err)) };
            let described = unsafe {
                let d = exc.bstrDescription.to_string();
                ManuallyDrop::drop(&mut exc.bstrSource);
                ManuallyDrop::drop(&mut exc.bstrDescription);
                ManuallyDrop::drop(&mut exc.bstrHelpFile);
                d
            };
            r.map_err(|e| {
                let why = if e.code() == DISP_E_EXCEPTION && !described.is_empty() { described } else { e.message() };
                format!("{name}: {why}")
            })?;
            Ok(result)
        }
        fn get(&self, name: &str) -> Result<Var, String> {
            self.invoke(name, DISPATCH_PROPERTYGET | DISPATCH_METHOD, vec![])
        }
        fn get_obj(&self, name: &str) -> Result<Obj, String> {
            self.get(name)?.object().ok_or_else(|| format!("{name}: 개체가 아닙니다"))
        }
        fn call(&self, name: &str, args: Vec<Var>) -> Result<Var, String> {
            self.invoke(name, DISPATCH_METHOD | DISPATCH_PROPERTYGET, args)
        }
        fn call_obj(&self, name: &str, args: Vec<Var>) -> Result<Obj, String> {
            self.call(name, args)?.object().ok_or_else(|| format!("{name}: 개체가 아닙니다"))
        }
        fn put(&self, name: &str, value: Var) -> Result<(), String> {
            self.invoke(name, DISPATCH_PROPERTYPUT, vec![value]).map(drop)
        }
        fn entry_id(&self) -> Result<String, String> {
            self.get("EntryID")?.string().ok_or_else(|| "EntryID: 문자열이 아닙니다".into())
        }
    }

    /// Runs `f` inside a single-threaded COM apartment on this thread.
    fn in_apartment<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok().map_err(|e| format!("COM을 시작하지 못했습니다: {}", e.message()))?;
        let r = f();
        unsafe { CoUninitialize() };
        r
    }

    pub fn run(ops: &[Op]) -> Result<Vec<OpResult>, String> {
        in_apartment(|| run_in_apartment(ops))
    }

    pub fn read(filter: &str, own: &BTreeSet<String>) -> Result<Vec<DesktopEvent>, String> {
        in_apartment(|| {
            let (ns, _) = open()?;
            let items = ns.call_obj("GetDefaultFolder", vec![Var::i4(OL_FOLDER_CALENDAR)])?.get_obj("Items")?;
            // Recurrences expand only on a collection sorted by Start, before Restrict; Count is then meaningless.
            items.call("Sort", vec![Var::bstr("[Start]")])?;
            items.put("IncludeRecurrences", Var::boolean(true))?;
            let found = items.call_obj("Restrict", vec![Var::bstr(filter)])?;
            let mut rows = Vec::new();
            let mut next = found.call("GetFirst", vec![])?.object();
            while let Some(it) = next {
                if rows.len() >= READ_LIMIT {
                    break;
                }
                if let Some(row) = event(&it) {
                    rows.push(row);
                }
                next = found.call("GetNext", vec![])?.object();
            }
            Ok(clean_events(rows, own))
        })
    }

    pub fn selected_mail() -> Option<(String, String)> {
        in_apartment(|| {
            let win = application()?.get_obj("ActiveWindow")?;
            // A mail open in its own window (Inspector) or the selection in the main window (Explorer).
            let item = if win.get("Class")?.int() == Some(OL_INSPECTOR_CLASS) {
                win.get_obj("CurrentItem")?
            } else {
                let sel = win.get_obj("Selection")?;
                if sel.get("Count")?.int().unwrap_or(0) < 1 {
                    return Err("선택한 항목이 없습니다".into());
                }
                sel.call_obj("Item", vec![Var::i4(1)])?
            };
            if item.get("Class")?.int() != Some(OL_MAIL_CLASS) {
                return Err("메일이 아닙니다".into());
            }
            let subject = item.get("Subject").ok().and_then(|v| v.string()).map(|s| s.trim().to_string()).unwrap_or_default();
            Ok((item.entry_id()?, subject))
        })
        .ok()
    }

    pub fn open_mail(entry_id: &str) -> Result<(), String> {
        in_apartment(|| {
            let session = application()?.get_obj("Session")?;
            session.call_obj("GetItemFromID", vec![Var::bstr(entry_id)])?.call("Display", vec![]).map(drop)
        })
    }

    /// The item's `THINGS_PROP` user property, if it has one.
    fn things_prop(it: &Obj) -> Result<Option<Obj>, String> {
        Ok(it.get_obj("UserProperties")?.call("Find", vec![Var::bstr(THINGS_PROP)])?.object())
    }

    /// The `THINGS_PROP` value this app stamped on its placeholders; None on any other item.
    fn things_key(it: &Obj) -> Option<String> {
        things_prop(it).ok()??.get("Value").ok()?.string()
    }

    /// One calendar item as read; None for non-appointments, cancelled meetings or unreadable items.
    fn event(it: &Obj) -> Option<ReadItem> {
        if it.get("Class").ok()?.int()? != OL_APPOINTMENT_CLASS {
            return None;
        }
        let status = it.get("MeetingStatus").ok().and_then(|v| v.int()).unwrap_or(0);
        if status == OL_MEETING_CANCELED || status == OL_MEETING_RECEIVED_AND_CANCELED {
            return None;
        }
        let entry_id = it.entry_id().ok()?;
        let uid = it.get("GlobalAppointmentID").ok().and_then(|v| v.string()).filter(|s| !s.is_empty()).unwrap_or_else(|| entry_id.clone());
        let start = ms_from_ole(it.get("StartUTC").ok()?.f64()?);
        let end = ms_from_ole(it.get("EndUTC").ok()?.f64()?);
        let text = |name: &str| it.get(name).ok().and_then(|v| v.string()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        Some(ReadItem {
            things_key: things_key(it),
            entry_id,
            event: DesktopEvent { uid, title: text("Subject").unwrap_or_default(), start, end: end.max(start), all_day: it.get("AllDayEvent").map(|v| v.truthy()).unwrap_or(false), location: text("Location") },
        })
    }

    /// Outlook's MAPI namespace, and the application object that owns it.
    fn open() -> Result<(Obj, Obj), String> {
        let app = application()?;
        let ns = app.call_obj("GetNamespace", vec![Var::bstr("MAPI")])?;
        Ok((ns, app))
    }

    /// Outlook's application object (the running Outlook, or a new one if none is running).
    fn application() -> Result<Obj, String> {
        let clsid = unsafe { CLSIDFromProgID(w!("Outlook.Application")) }.map_err(|_| "클래식 Outlook을 찾지 못했습니다(새 Outlook에서는 쓸 수 없습니다)".to_string())?;
        let app: IDispatch = unsafe { CoCreateInstance(&clsid, None, CLSCTX_LOCAL_SERVER) }.map_err(|e| format!("Outlook을 열지 못했습니다: {}", e.message()))?;
        Ok(Obj(app))
    }

    struct Outlook {
        ns: Obj,
        items: Obj,
        trash: String,
    }

    fn run_in_apartment(ops: &[Op]) -> Result<Vec<OpResult>, String> {
        let (ns, _app) = open()?;
        let items = ns.call_obj("GetDefaultFolder", vec![Var::i4(OL_FOLDER_CALENDAR)])?.get_obj("Items")?;
        let trash = ns.call_obj("GetDefaultFolder", vec![Var::i4(OL_FOLDER_DELETED_ITEMS)])?.entry_id()?;
        let ol = Outlook { ns, items, trash };
        Ok(ops.iter().map(|op| one(&ol, op).unwrap_or_else(|e| OpResult { error: Some(e), ..Default::default() })).collect())
    }

    /// The item, unless it is gone or in Deleted Items (the user removed it).
    fn find(ol: &Outlook, id: &str) -> Option<Obj> {
        let it = ol.ns.call_obj("GetItemFromID", vec![Var::bstr(id)]).ok()?;
        let folder = it.get_obj("Parent").ok()?.entry_id().ok()?;
        (folder != ol.trash).then_some(it)
    }

    fn set_busy(it: &Obj, key: &str, start: &str, end: &str, subject: &str) -> Result<(), String> {
        let s = parse_utc_ms(start).ok_or_else(|| format!("시작 시각을 읽지 못했습니다: {start}"))?;
        let e = parse_utc_ms(end).ok_or_else(|| format!("끝 시각을 읽지 못했습니다: {end}"))?;
        it.put("Subject", Var::bstr(subject))?;
        it.put("StartUTC", Var::date(ole_date(s)))?;
        it.put("EndUTC", Var::date(ole_date(e)))?;
        it.put("BusyStatus", Var::i4(OL_BUSY))?;
        it.put("Sensitivity", Var::i4(OL_PRIVATE))?;
        it.put("ReminderSet", Var::boolean(false))?;
        // Marks the item as ours for reading Outlook back, whatever its subject (see THINGS_PROP).
        let prop = match things_prop(it)? {
            Some(p) => p,
            None => it.get_obj("UserProperties")?.call_obj("Add", vec![Var::bstr(THINGS_PROP), Var::i4(OL_TEXT), Var::boolean(false)])?,
        };
        prop.put("Value", Var::bstr(key))?;
        it.call("Save", vec![]).map(drop)
    }

    fn one(ol: &Outlook, op: &Op) -> Result<OpResult, String> {
        let done = |id: Option<String>| OpResult { ok: true, id, ..Default::default() };
        let gone = || OpResult { gone: true, ..Default::default() };
        Ok(match op {
            Op::Create { key, start, end, subject, .. } => {
                let it = ol.items.call_obj("Add", vec![Var::i4(OL_APPOINTMENT_ITEM)])?;
                set_busy(&it, key, start, end, subject)?;
                done(Some(it.entry_id()?))
            }
            Op::Update { key, id, start, end, subject, .. } => match find(ol, id) {
                None => gone(),
                Some(it) => {
                    set_busy(&it, key, start, end, subject)?;
                    done(Some(it.entry_id()?))
                }
            },
            Op::Delete { id, .. } => match find(ol, id) {
                None => gone(),
                Some(it) => {
                    it.call("Delete", vec![])?;
                    done(None)
                }
            },
        })
    }
}
