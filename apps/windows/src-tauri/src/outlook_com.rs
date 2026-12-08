//! Desktop (classic) Outlook through its COM object model, called directly from the app (late-bound IDispatch).
//! No helper process is started. Each run uses its own single-threaded apartment on a fresh thread.

use shell_core::outlook_busy::{Op, OpResult};

#[cfg(not(windows))]
pub fn run(_ops: &[Op]) -> Result<Vec<OpResult>, String> {
    Err("Outlook 쓰기는 Windows에서만 됩니다".into())
}

#[cfg(windows)]
pub fn run(ops: &[Op]) -> Result<Vec<OpResult>, String> {
    let ops = ops.to_vec();
    std::thread::spawn(move || imp::run(&ops)).join().map_err(|_| "Outlook 작업이 중단되었습니다".to_string())?
}

#[cfg(windows)]
mod imp {
    use std::mem::ManuallyDrop;

    use shell_core::outlook_busy::{ole_date, parse_utc_ms, Op, OpResult};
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

    pub fn run(ops: &[Op]) -> Result<Vec<OpResult>, String> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok().map_err(|e| format!("COM을 시작하지 못했습니다: {}", e.message()))?;
        let r = run_in_apartment(ops);
        unsafe { CoUninitialize() };
        r
    }

    struct Outlook {
        ns: Obj,
        items: Obj,
        trash: String,
    }

    fn run_in_apartment(ops: &[Op]) -> Result<Vec<OpResult>, String> {
        let clsid = unsafe { CLSIDFromProgID(w!("Outlook.Application")) }.map_err(|_| "클래식 Outlook을 찾지 못했습니다(새 Outlook에서는 쓸 수 없습니다)".to_string())?;
        let app: IDispatch = unsafe { CoCreateInstance(&clsid, None, CLSCTX_LOCAL_SERVER) }.map_err(|e| format!("Outlook을 열지 못했습니다: {}", e.message()))?;
        let app = Obj(app);
        let ns = app.call_obj("GetNamespace", vec![Var::bstr("MAPI")])?;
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

    fn set_busy(it: &Obj, start: &str, end: &str, subject: &str) -> Result<(), String> {
        let s = parse_utc_ms(start).ok_or_else(|| format!("시작 시각을 읽지 못했습니다: {start}"))?;
        let e = parse_utc_ms(end).ok_or_else(|| format!("끝 시각을 읽지 못했습니다: {end}"))?;
        it.put("Subject", Var::bstr(subject))?;
        it.put("StartUTC", Var::date(ole_date(s)))?;
        it.put("EndUTC", Var::date(ole_date(e)))?;
        it.put("BusyStatus", Var::i4(OL_BUSY))?;
        it.put("Sensitivity", Var::i4(OL_PRIVATE))?;
        it.put("ReminderSet", Var::boolean(false))?;
        it.call("Save", vec![]).map(drop)
    }

    fn one(ol: &Outlook, op: &Op) -> Result<OpResult, String> {
        let done = |id: Option<String>| OpResult { ok: true, id, ..Default::default() };
        let gone = || OpResult { gone: true, ..Default::default() };
        Ok(match op {
            Op::Create { start, end, subject, .. } => {
                let it = ol.items.call_obj("Add", vec![Var::i4(OL_APPOINTMENT_ITEM)])?;
                set_busy(&it, start, end, subject)?;
                done(Some(it.entry_id()?))
            }
            Op::Update { id, start, end, subject, .. } => match find(ol, id) {
                None => gone(),
                Some(it) => {
                    set_busy(&it, start, end, subject)?;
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
