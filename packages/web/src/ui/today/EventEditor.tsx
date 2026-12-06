import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { DEFAULT_EVENT_ALERT_MINUTES, toZoned, type CalendarEvent, type Freq, type OutlookBusy, type ZonedStr } from '@todo/core';
import { useReplica, useStoreInstance } from '../../store/useStore';
import { addBlock, createEvent, deleteEvent, localZone, updateBlock, updateEvent } from '../../store/actions';
import { useUi } from '../uiState';
import { Sheet } from './Sheet';
import { atMinutes, fmtMin, parseHm, snap } from './zoned';
import './calendar.css';
import { busyNotMirrored, useOutlook } from '../../sync/outlook';

type Open = { kind: 'event'; id?: string; start?: ZonedStr; allDay?: boolean } | { kind: 'time'; todoId: string } | null;
interface CalCtx { openEvent(id?: string, start?: ZonedStr, allDay?: boolean): void; openTimeSheet(todoId: string): void; showOutlook(): void }
const Ctx = createContext<CalCtx | null>(null);
export const useCalendar = () => { const c = useContext(Ctx); if (!c) throw new Error('CalendarProvider missing'); return c; };

export function CalendarProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const ui = useUi();
  const openEvent = useCallback((id?: string, start?: ZonedStr, allDay?: boolean) => setOpen({ kind: 'event', id, start, allDay }), []);
  const openTimeSheet = useCallback((todoId: string) => setOpen({ kind: 'time', todoId }), []);
  const showOutlook = useCallback(() => ui.showToast('Outlook 일정은 Outlook에서 고칩니다'), [ui]);
  const value = useMemo(() => ({ openEvent, openTimeSheet, showOutlook }), [openEvent, openTimeSheet, showOutlook]);
  const close = () => setOpen(null);
  return (
    <Ctx.Provider value={value}>
      {children}
      {open?.kind === 'event' && <EventEditor id={open.id} start={open.start} allDay={open.allDay} onClose={close} />}
      {open?.kind === 'time' && <TimeSheet todoId={open.todoId} onClose={close} />}
    </Ctx.Provider>
  );
}

const ALERTS: [string, string][] = [['', '없음'], ['0', '정시'], ['5', '5분 전'], ['10', '10분 전'], ['30', '30분 전'], ['60', '1시간 전']];
const REPEATS: [string, string][] = [['', '반복 안 함'], ['daily', '매일'], ['weekly', '매주'], ['monthly', '매월'], ['yearly', '매년']];
const BUSY: [OutlookBusy, string][] = [['auto', '자동 (근무 시간이면 표시)'], ['on', '항상 표시'], ['off', '표시 안 함']];

function nextQuarter(zone: string) {
  const n = Temporal.Now.zonedDateTimeISO(zone);
  return { date: n.toPlainDate().toString(), min: Math.min(snap(n.hour * 60 + n.minute + 14, 15), 23 * 60) };
}

function EventEditor({ id, start, allDay: allDayInit, onClose }: { id?: string; start?: ZonedStr; allDay?: boolean; onClose(): void }) {
  const store = useStoreInstance();
  const ui = useUi();
  const zone = localZone();
  const existing = useReplica().state.events.find((e) => e.id === id);
  const init = (() => {
    if (existing) {
      const s = toZoned(existing.start).withTimeZone(zone), e = toZoned(existing.end).withTimeZone(zone);
      return { date: s.toPlainDate().toString(), start: fmtMin(s.hour * 60 + s.minute), end: fmtMin(e.hour * 60 + e.minute) };
    }
    const s = start ? toZoned(start).withTimeZone(zone) : null;
    const q = nextQuarter(zone);
    const date = s ? s.toPlainDate().toString() : q.date;
    const m = s ? s.hour * 60 + s.minute : q.min;
    return { date, start: fmtMin(m), end: fmtMin(Math.min(m + 60, 23 * 60 + 59)) };
  })();
  const [title, setTitle] = useState(existing?.title ?? '');
  const [date, setDate] = useState(init.date);
  const [allDay, setAllDay] = useState(existing?.allDay ?? !!allDayInit);
  const [from, setFrom] = useState(init.start);
  const [to, setTo] = useState(init.end);
  const [location, setLocation] = useState(existing?.location ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [repeat, setRepeat] = useState<string>(existing?.repeat?.freq ?? '');
  const [alert, setAlert] = useState<string>(existing ? (existing.alertMinutes === null ? '' : String(existing.alertMinutes)) : String(DEFAULT_EVENT_ALERT_MINUTES));
  const [busy, setBusy] = useState<OutlookBusy>(existing?.outlookBusy ?? 'auto');

  const outlook = useOutlook();
  const build = (): Omit<CalendarEvent, 'id'> | null => {
    if (!date) return null;
    let s: ZonedStr, e: ZonedStr;
    if (allDay) { s = atMinutes(date, 0, zone); e = atMinutes(date, 1440, zone); }
    else {
      const a = parseHm(from) ?? 9 * 60; let b = parseHm(to) ?? a + 60;
      if (b <= a) b += 1440; // ends after midnight
      s = atMinutes(date, a, zone); e = atMinutes(date, b, zone);
    }
    const ev: Omit<CalendarEvent, 'id'> = {
      title: title.trim() || '새 일정', start: s, end: e, allDay, notes, outlookBusy: busy,
      alertMinutes: alert === '' ? null : Number(alert),
      ...(location.trim() ? { location: location.trim() } : {}),
      ...(repeat ? { repeat: { freq: repeat as Freq, interval: 1 } } : {}),
    };
    return ev;
  };
  const draft = build();
  const notMirrored = !!draft && busyNotMirrored(outlook, { ...draft, id: existing?.id ?? 'new' }, zone);
  const save = () => {
    const ev = build();
    if (!ev) return;
    if (existing) updateEvent(store, existing.id, { ...ev, location: ev.location, repeat: ev.repeat });
    else createEvent(store, ev);
    ui.showToast(existing ? '일정을 고쳤습니다' : '일정을 추가했습니다');
    onClose();
  };

  return (
    <Sheet label="일정 편집" onClose={onClose} className="event-editor">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input className="ee-title" aria-label="제목" placeholder="새 일정" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="ee-grid">
          <label>날짜<input type="date" aria-label="날짜" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="ee-check"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />종일</label>
          {!allDay && <>
            <label>시작<input type="time" aria-label="시작" step={300} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>종료<input type="time" aria-label="종료" step={300} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </>}
          <label className="wide">장소<input aria-label="장소" value={location} onChange={(e) => setLocation(e.target.value)} /></label>
          <label>반복<select aria-label="반복" value={repeat} onChange={(e) => setRepeat(e.target.value)}>{REPEATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label>알림<select aria-label="알림" value={alert} onChange={(e) => setAlert(e.target.value)}>{ALERTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="wide">Outlook에 바쁨 표시<select aria-label="Outlook에 바쁨 표시" value={busy} onChange={(e) => setBusy(e.target.value as OutlookBusy)}>{BUSY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {notMirrored && <p className="ee-warn wide" role="note">Outlook에 반영 안 됨 — 지금 연결은 Outlook에 쓰지 못합니다. 회사 달력에서 직접 막아 두세요.</p>}
          <label className="wide">메모<textarea aria-label="메모" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </div>
        <div className="sheet-actions">
          {existing && <button type="button" className="danger" onClick={() => { deleteEvent(store, existing.id); ui.showToast('일정을 지웠습니다'); onClose(); }}>삭제</button>}
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onClose}>취소</button>
          <button type="submit" className="primary">저장</button>
        </div>
      </form>
    </Sheet>
  );
}

/** "시간 잡기": pick a start and length for a to-do's time block today (or on its When date). */
function TimeSheet({ todoId, onClose }: { todoId: string; onClose(): void }) {
  const store = useStoreInstance();
  const ui = useUi();
  const zone = localZone();
  const t = useReplica().state.todos.find((x) => x.id === todoId);
  const q = nextQuarter(zone);
  const [date, setDate] = useState(t?.when.kind === 'date' && t.when.date > q.date ? t.when.date : q.date);
  const [from, setFrom] = useState(fmtMin(q.min));
  const [len, setLen] = useState('60');
  const save = () => {
    const a = parseHm(from); if (a === null || !date) return;
    const start = atMinutes(date, a, zone);
    const id = addBlock(store, todoId, start, zone);
    if (len !== '60') updateBlock(store, id, start, atMinutes(date, a + Number(len), zone));
    ui.showToast(`${from}에 시간을 잡았습니다`);
    onClose();
  };
  return (
    <Sheet label="시간 잡기" onClose={onClose} className="time-sheet">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <p className="sheet-title">{t?.title || '할 일'}</p>
        <div className="ee-grid">
          <label>날짜<input type="date" aria-label="날짜" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label>시작<input type="time" aria-label="시작" step={300} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>길이<select aria-label="길이" value={len} onChange={(e) => setLen(e.target.value)}>
            {[['15', '15분'], ['30', '30분'], ['45', '45분'], ['60', '1시간'], ['90', '1시간 30분'], ['120', '2시간'], ['180', '3시간']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
        </div>
        <div className="sheet-actions"><span style={{ flex: 1 }} /><button type="button" onClick={onClose}>취소</button><button type="submit" className="primary">잡기</button></div>
      </form>
    </Sheet>
  );
}
