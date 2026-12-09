import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { DEFAULT_EVENT_ALERT_MINUTES, externalSourceLabel, isWorkEvent, itemsOn, toZoned, type CalendarEvent, type Freq, type OutlookBusy, type ZonedStr } from '@todo/core';
import { useReplica, useStoreInstance } from '../../store/useStore';
import { addBlock, createEvent, deleteEvent, localZone, setExternalBusy, updateBlock, updateEvent } from '../../store/actions';
import { useUi } from '../uiState';
import { Sheet } from './Sheet';
import { atMinutes, fmtMin, minutesOf, parseHm, snap } from './zoned';
import './calendar.css';
import { busyNotMirrored, useOutlook } from '../../sync/outlook';
import { desktopWriterOn } from '../../sync/desktopOutlook';

type Open = { kind: 'event'; id?: string; start?: ZonedStr; allDay?: boolean } | { kind: 'time'; todoId: string } | { kind: 'external'; id: string } | null;
interface CalCtx { openEvent(id?: string, start?: ZonedStr, allDay?: boolean): void; openTimeSheet(todoId: string): void; showExternal(id: string): void }
const Ctx = createContext<CalCtx | null>(null);
export const useCalendar = () => { const c = useContext(Ctx); if (!c) throw new Error('CalendarProvider missing'); return c; };

export function CalendarProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const ui = useUi();
  const openEvent = useCallback((id?: string, start?: ZonedStr, allDay?: boolean) => setOpen({ kind: 'event', id, start, allDay }), []);
  const openTimeSheet = useCallback((todoId: string) => setOpen({ kind: 'time', todoId }), []);
  const showExternal = useCallback((id: string) => setOpen({ kind: 'external', id }), []);
  const value = useMemo(() => ({ openEvent, openTimeSheet, showExternal }), [openEvent, openTimeSheet, showExternal]);
  const close = () => setOpen(null);
  return (
    <Ctx.Provider value={value}>
      {children}
      {open?.kind === 'event' && <EventEditor id={open.id} start={open.start} allDay={open.allDay} onClose={close} />}
      {open?.kind === 'time' && <TimeSheet todoId={open.todoId} onClose={close} />}
      {open?.kind === 'external' && <ExternalSheet id={open.id} onClose={close} />}
    </Ctx.Provider>
  );
}

const ALERTS: [string, string][] = [['', '없음'], ['0', '정시'], ['5', '5분 전'], ['10', '10분 전'], ['30', '30분 전'], ['60', '1시간 전']];
const REPEATS: [string, string][] = [['', '반복 안 함'], ['daily', '매일'], ['weekly', '매주'], ['monthly', '매월'], ['yearly', '매년']];
const BUSY: [OutlookBusy, string][] = [['auto', '업무 영역이면 업무 시간에 표시'], ['on', '항상 바쁨으로 표시'], ['off', '표시하지 않음']];
/** Kakao is a personal calendar: it reaches Outlook only when the user asks for it. */
const KAKAO_BUSY: [OutlookBusy, string][] = [['auto', '표시하지 않음'], ['on', '항상 바쁨으로 표시']];

function nextQuarter(zone: string) {
  const n = Temporal.Now.zonedDateTimeISO(zone);
  return { date: n.toPlainDate().toString(), min: Math.min(snap(n.hour * 60 + n.minute + 14, 15), 23 * 60) };
}

function EventEditor({ id, start, allDay: allDayInit, onClose }: { id?: string; start?: ZonedStr; allDay?: boolean; onClose(): void }) {
  const store = useStoreInstance();
  const ui = useUi();
  const zone = localZone();
  const state = useReplica().state;
  const existing = state.events.find((e) => e.id === id);
  const areas = state.areas.filter((a) => !a.trashedAt);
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
  const [areaId, setAreaId] = useState(existing?.areaId ?? '');
  // Extra fields start folded unless this event already uses one.
  const [more, setMore] = useState(!!existing && (!!existing.location || !!existing.repeat || !!existing.notes.trim() || existing.outlookBusy !== 'auto' || !!existing.areaId || existing.alertMinutes !== DEFAULT_EVENT_ALERT_MINUTES));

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
      ...(areaId ? { areaId } : {}),
      ...(repeat ? { repeat: { freq: repeat as Freq, interval: 1 } } : {}),
    };
    return ev;
  };
  const draft = build();
  const notMirrored = !!draft && !desktopWriterOn() && busyNotMirrored(outlook, { ...draft, id: existing?.id ?? 'new' }, zone, isWorkEvent(state, draft));
  const save = () => {
    const ev = build();
    if (!ev) return;
    if (existing) updateEvent(store, existing.id, { ...ev, location: ev.location, repeat: ev.repeat, areaId: ev.areaId ?? null });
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
          {more ? <>
            <label className="wide">장소<input aria-label="장소" value={location} onChange={(e) => setLocation(e.target.value)} /></label>
            <label>반복<select aria-label="반복" value={repeat} onChange={(e) => setRepeat(e.target.value)}>{REPEATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>알림<select aria-label="알림" value={alert} onChange={(e) => setAlert(e.target.value)}>{ALERTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>영역<select aria-label="영역" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">없음</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
              {areaId && !areas.some((a) => a.id === areaId) && <option value={areaId}>(지운 영역)</option>}
            </select></label>
            <label className="wide">Outlook에 바쁨 표시<select aria-label="Outlook에 바쁨 표시" value={busy} onChange={(e) => setBusy(e.target.value as OutlookBusy)}>{BUSY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="wide">메모<textarea aria-label="메모" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          </> : <button type="button" className="ee-more wide" onClick={() => setMore(true)}>더 보기<span>장소 · 반복 · 알림 · 영역 · Outlook · 메모</span></button>}
          {notMirrored && <p className="ee-warn wide" role="note">Outlook에 반영 안 됨: 지금 연결은 Outlook에 쓰지 못합니다. 회사 달력에서 직접 막아 두세요.</p>}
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

interface Busy { s: number; e: number; title: string }
/** The day's timed items (events, Outlook, other blocks) as minute ranges. */
function busyOn(state: Parameters<typeof itemsOn>[0], date: string, zone: string): Busy[] {
  return itemsOn(state, date, zone).filter((i) => i.kind === 'block' || !i.event.allDay).map((i) => {
    const [a, b] = i.kind === 'block' ? [i.block.start, i.block.end] : i.kind === 'event' ? [i.start, i.end] : [i.event.start, i.event.end];
    return { s: Math.max(0, minutesOf(a, date, zone)), e: Math.min(1440, minutesOf(b, date, zone)), title: i.kind === 'block' ? i.todo.title || '할 일' : i.event.title };
  }).sort((x, y) => x.s - y.s);
}
/** First quarter-hour from `from` where `len` minutes fit between busy ranges (or `from` if the day is full). */
export function firstFree(busy: Busy[], from: number, len: number): number {
  for (let t = from; t + len <= 24 * 60; t += 15) if (!busy.some((b) => b.s < t + len && t < b.e)) return t;
  return from;
}

/** "시간 잡기": pick a start and length for a to-do's time block, seeing what else is on that day. */
function TimeSheet({ todoId, onClose }: { todoId: string; onClose(): void }) {
  const store = useStoreInstance();
  const ui = useUi();
  const zone = localZone();
  const state = useReplica().state;
  const t = state.todos.find((x) => x.id === todoId);
  const q = nextQuarter(zone);
  const [date, setDate] = useState(t?.when.kind === 'date' && t.when.date > q.date ? t.when.date : q.date);
  const [len, setLen] = useState('60');
  const busy = useMemo(() => busyOn(state, date, zone), [state, date, zone]);
  const [from, setFrom] = useState(() => fmtMin(firstFree(busyOn(state, date, zone), date === q.date ? q.min : 9 * 60, 60)));
  const a = parseHm(from);
  const clash = a === null ? [] : busy.filter((b) => b.s < a + Number(len) && a < b.e);
  const save = () => {
    if (a === null || !date) return;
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
        {clash.length > 0 && <p className="ee-warn" role="note">이 시간에 {clash.map((c) => `‘${c.title}’`).join(', ')} 일정이 겹칩니다.</p>}
        <div className="ts-day" aria-label="이날 일정">
          {busy.length ? busy.map((b, i) => <span key={i} className="ts-busy">{fmtMin(b.s)}–{fmtMin(b.e)} {b.title}</span>) : <span className="ts-free">이날은 비어 있습니다</span>}
        </div>
        <div className="sheet-actions"><span style={{ flex: 1 }} /><button type="button" onClick={onClose}>취소</button><button type="submit" className="primary">잡기</button></div>
      </form>
    </Sheet>
  );
}

/** An Outlook or 카카오 event: what it is and when, read-only, with where it can be changed. */
function ExternalSheet({ id, onClose }: { id: string; onClose(): void }) {
  const store = useStoreInstance();
  const ev = useReplica().state.external.find((x) => x.id === id);
  const zone = localZone();
  const src = externalSourceLabel(id);
  const when = (() => {
    if (!ev) return '';
    const a = Temporal.ZonedDateTime.from(ev.start).withTimeZone(zone), b = Temporal.ZonedDateTime.from(ev.end).withTimeZone(zone);
    const day = `${a.month}월 ${a.day}일 (${'월화수목금토일'[a.dayOfWeek - 1]})`;
    if (ev.allDay) return `${day} · 하루 종일`;
    const hm = (z: Temporal.ZonedDateTime) => `${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`;
    return `${day} · ${hm(a)}–${hm(b)}`;
  })();
  return (
    <Sheet label={ev?.title || `${src} 일정`} onClose={onClose} className="external-sheet" focusSelf>
      <p className="sheet-title">{ev?.title || `${src} 일정`}</p>
      {ev ? <dl className="xs-facts">
        <div><dt>언제</dt><dd>{when}</dd></div>
        {ev.location && <div><dt>장소</dt><dd>{ev.location}</dd></div>}
        <div><dt>캘린더</dt><dd>{src}</dd></div>
      </dl> : <p className="ts-free">이 일정은 더 이상 없습니다.</p>}
      {ev && src === '카카오' && <label className="xs-busy">Outlook에 바쁨 표시<select aria-label="Outlook 바쁨" value={ev.outlookBusy === 'on' ? 'on' : 'auto'} onChange={(e) => setExternalBusy(store, id, e.target.value as OutlookBusy)}>{KAKAO_BUSY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
      <p className="xs-note">{src === '카카오'
        ? '카카오톡 캘린더에서 가져온 일정이라 내용은 여기서 고칠 수 없습니다. 개인 일정이라 회사 Outlook에는 올리지 않습니다. ‘항상 바쁨으로 표시’를 고르면 제목 없이 ‘바쁨’으로만 막아 둡니다.'
        : 'Outlook에서 가져온 일정이라 여기서는 고칠 수 없습니다. Outlook에서 고치면 다음 동기화 때 반영됩니다.'}</p>
      <div className="sheet-actions"><span style={{ flex: 1 }} /><button type="button" onClick={onClose}>닫기</button></div>
    </Sheet>
  );
}
