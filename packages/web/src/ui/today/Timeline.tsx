import { XIcon } from '../icons';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { externalSourceLabel, isWorkTodo, type Ctx, type TimelineItem } from '@todo/core';
import { useReplica, useStoreInstance } from '../../store/useStore';
import { addBlock, deleteBlock, updateBlock } from '../../store/actions';
import { useUi } from '../uiState';
import { TODO_MIME, getDragTodo, setDragTodo, useDragTodo } from '../dragState';
import { useCalendar } from './EventEditor';
import { atMinutes, fmtMin, minutesOf, snap } from './zoned';
import { HOLD_MS, SLOP_PX } from '../gestures';
import { marksOutlookBusy, useOutlook } from '../../sync/outlook';
import { desktopWriterOn } from '../../sync/desktopOutlook';

export const HOUR_PX = 40;
const DRAG_HOURS: [number, number] = [7, 22];
interface Placed { item: TimelineItem; s: number; e: number; lane: number; lanes: number }
interface Seg { from: number; to: number; items: Placed[] } // hours [from, to)

const key = (i: TimelineItem) => (i.kind === 'block' ? `b:${i.block.id}` : i.kind === 'external' ? `x:${i.event.id}` : `e:${i.event.id}:${i.start}`);
const range = (i: TimelineItem): [string, string] => (i.kind === 'event' ? [i.start, i.end] : i.kind === 'external' ? [i.event.start, i.event.end] : [i.block.start, i.block.end]);
const title = (i: TimelineItem) => (i.kind === 'block' ? i.todo.title || '할 일' : i.event.title);

/** " · Outlook에 바쁨으로 표시합니다" when a block on `date` at [s, e) minutes is mirrored to the work calendar as busy (only 업무 to-dos are). */
export function blockBusyNote(o: ReturnType<typeof useOutlook>, date: string, s: number, e: number, zone: string, work: boolean): string {
  return marksOutlookBusy(o, desktopWriterOn(),
    { id: 'b', title: '', notes: '', alertMinutes: null, outlookBusy: 'auto', allDay: false, start: atMinutes(date, s, zone), end: atMinutes(date, e, zone) }, zone, work) ? ' · Outlook에 바쁨으로 표시합니다' : '';
}

/** Only the hours that hold something (all of 07–22 while a to-do is being dragged), as contiguous segments. */
export function layout(items: TimelineItem[], date: string, zone: string, dragging: boolean, extra?: [number, number]): Seg[] {
  const placed = items.map((item) => {
    const [a, b] = range(item);
    const s = Math.max(0, minutesOf(a, date, zone)), e = Math.min(1440, Math.max(minutesOf(b, date, zone), s + 15));
    return { item, s, e, lane: 0, lanes: 1 };
  });
  const hours = new Set<number>();
  for (const p of placed) for (let h = Math.floor(p.s / 60); h < Math.ceil(p.e / 60); h++) hours.add(h);
  if (dragging) for (let h = DRAG_HOURS[0]; h < DRAG_HOURS[1]; h++) hours.add(h);
  if (extra) for (let h = extra[0]; h < extra[1]; h++) hours.add(h);
  const sorted = [...hours].sort((a, b) => a - b);
  const segs: Seg[] = [];
  for (const h of sorted) { const last = segs[segs.length - 1]; if (last && last.to === h) last.to = h + 1; else segs.push({ from: h, to: h + 1, items: [] }); }
  for (const p of placed) segs.find((g) => p.s >= g.from * 60 && p.s < g.to * 60)?.items.push(p);
  for (const g of segs) { // greedy lanes per overlapping cluster
    const its = g.items.sort((a, b) => a.s - b.s || b.e - a.e);
    let cluster: Placed[] = [], ends: number[] = [], clusterEnd = -1;
    const flush = () => { for (const c of cluster) c.lanes = ends.length; cluster = []; ends = []; };
    for (const p of its) {
      if (p.s >= clusterEnd) flush();
      let lane = ends.findIndex((e) => e <= p.s);
      if (lane < 0) { lane = ends.length; ends.push(p.e); } else ends[lane] = p.e;
      p.lane = lane; cluster.push(p); clusterEnd = Math.max(clusterEnd, p.e);
    }
    flush();
  }
  return segs;
}

/** One day's timeline. `hours` pins the shown range (week view columns line up); `compact` drops the hour gutter. */
export function Timeline({ items, date, ctx, label, hours, compact, capped }: { items: TimelineItem[]; date: string; ctx: Ctx; label: string; hours?: [number, number]; compact?: boolean;
  /** Today: the timeline keeps a bounded height and scrolls inside, so a busy day or a drag never shoves the list down. */ capped?: boolean }) {
  const store = useStoreInstance();
  const ui = useUi();
  const cal = useCalendar();
  const dragTodo = useDragTodo();
  const [guide, setGuide] = useState<{ seg: number; min: number } | null>(null);
  const [live, setLive] = useState<{ id: string; s: number; e: number } | null>(null);
  const zone = ctx.zone;
  const nowMin = minutesOf(ctx.now.toZonedDateTimeISO(zone).toString(), date, zone);
  const nowInDay = nowMin >= 0 && nowMin < 1440;
  // Today always shows the current hour (and its red now line), once anything is scheduled.
  const nowSpan: [number, number] | undefined = capped && nowInDay && items.length ? [Math.floor(nowMin / 60), Math.floor(nowMin / 60) + 1] : undefined;
  const segs = layout(items, date, zone, !!dragTodo && !hours, hours ?? nowSpan);
  const outlook = useOutlook();
  const state = useReplica().state;
  /** " · Outlook에 바쁨" when a block of to-do `todoId` at [s, e) minutes is mirrored to the work calendar as busy. */
  const busyNote = (todoId: string, s: number, e: number) => {
    const t = state.todos.find((x) => x.id === todoId);
    return blockBusyNote(outlook, date, s, e, zone, !!t && isWorkTodo(state, t));
  };
  /** " · 14:00 임원 보고 일정과 겹칩니다" when [s, e) minutes runs into another item of the day (not the moving block itself). */
  const clashNote = (s: number, e: number, blockId?: string) => {
    const hit = items.find((i) => {
      if (i.kind === 'block' && i.block.id === blockId) return false;
      const [a, b] = range(i); const is = minutesOf(a, date, zone), ie = minutesOf(b, date, zone);
      return is < e && ie > s;
    });
    return hit ? ` · ${fmtMin(Math.max(0, minutesOf(range(hit)[0], date, zone)))} ${title(hit)} ${hit.kind === 'block' ? '시간 블록' : '일정'}과 겹칩니다` : '';
  };
  // Keyboard moves can carry a block into another hour segment (a remount): give it focus back afterwards.
  const refocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    document.querySelector<HTMLElement>(`[data-block-id="${refocus.current}"]`)?.focus({ preventScroll: false });
    refocus.current = null;
  });
  const gutter = compact ? 2 : 52;
  const scroller = useRef<HTMLDivElement>(null);
  const restHeight = useRef(0);
  const dragging = !!dragTodo && !hours;
  // Remember the resting height, so a drag (which opens 07–22) scrolls inside it instead of growing the page.
  useLayoutEffect(() => { if (capped && !dragging && scroller.current) restHeight.current = scroller.current.offsetHeight; });
  // Bring the current hour (or the first hour still to come) into view: on open, and when a drag opens the full day.
  const nowHour = Math.floor(nowMin / 60);
  // How many items sit below the visible part of a capped timeline (shown as a "아래에 n개 더" control).
  const [below, setBelow] = useState(0);
  const countBelow = () => {
    const el = scroller.current; if (!capped || !el || dragging) return; // frozen during a drag, so nothing shifts
    const edge = el.getBoundingClientRect().bottom - 4;
    setBelow([...el.querySelectorAll('.tl-item')].filter((i) => i.getBoundingClientRect().top > edge).length);
  };
  useEffect(countBelow);
  useEffect(() => {
    const el = scroller.current; if (!capped || !el) return;
    const hoursEls = [...el.querySelectorAll<HTMLElement>('.tl-hour')];
    const target = hoursEls.find((h) => Number(h.dataset.hour) >= nowHour) ?? hoursEls[hoursEls.length - 1];
    if (target) el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
  }, [capped, dragging, nowHour, segs.length]);
  if (!segs.length) {
    if (!capped) return null;
    // A quiet day still shows where time-blocking happens (and opens 07–22 here while a to-do is dragged).
    return (
      <section className="timeline capped tl-empty" aria-label={label}>
        <button type="button" className="tl-band" title="눌러서 일정 추가" onClick={() => cal.openEvent(undefined, atMinutes(date, Math.min(23, nowHour + 1) * 60, zone))}>
          <span>일정 없음</span><span className="tl-band-hint fine">{"\u00a0· "}할 일을 여기로 끌어 오면 시간을 잡습니다</span><span className="tl-band-hint coarse">{"\u00a0· "}할 일을 길게 눌러 여기로 끌어 오세요</span>
        </button>
      </section>
    );
  }

  const minAt = (seg: Seg, el: HTMLElement, clientY: number) => {
    const r = el.getBoundingClientRect();
    return Math.max(seg.from * 60, Math.min(seg.to * 60 - 15, seg.from * 60 + snap(((clientY - r.top) / HOUR_PX) * 60)));
  };

  return (
    <section className={`timeline${compact ? ' compact' : ''}${capped ? ' capped' : ''}${capped && !items.length ? ' tl-empty dragging' : ''}`} aria-label={label}>
      {capped && !items.length && <div className="tl-band" aria-hidden><span>여기에 놓아 시간 잡기</span></div>}
      <div ref={scroller} className="tl-scroll" onScroll={countBelow}
        // Dragging near the top or bottom edge of a capped timeline scrolls it, so every hour can be reached.
        onDragOver={capped ? (e) => { const r = e.currentTarget.getBoundingClientRect(); if (e.clientY < r.top + 28) e.currentTarget.scrollTop -= 12; else if (e.clientY > r.bottom - 28) e.currentTarget.scrollTop += 12; } : undefined}
        style={capped && dragging && restHeight.current ? { height: Math.max(restHeight.current, 160) } : undefined}>
      {segs.map((seg, si) => (
        <div key={seg.from} className="tl-seg-wrap">
          {si > 0 && (compact ? <div className="tl-gap" aria-hidden /> : (() => {
            const from = segs[si - 1]!.to;
            // The longer the free stretch, the more room it gets (12px for an hour, up to 36px), so free time reads at a glance.
            return <button type="button" className="tl-gap" style={{ height: 12 + Math.min(seg.from - from - 1, 4) * 6 }} title="이 시간에 일정 추가" aria-label={`${pad(from)}:00–${pad(seg.from)}:00 비어 있음, 일정 추가`}
              onClick={() => cal.openEvent(undefined, atMinutes(date, from * 60, zone))} />;
          })())}
          <div className="tl-seg" data-date={date} style={{ height: (seg.to - seg.from) * HOUR_PX }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(TODO_MIME) && !getDragTodo()) return;
              e.preventDefault(); e.dataTransfer.dropEffect = 'move';
              setGuide({ seg: seg.from, min: minAt(seg, e.currentTarget, e.clientY) });
            }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setGuide(null); }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData(TODO_MIME) || getDragTodo();
              const min = minAt(seg, e.currentTarget, e.clientY);
              setGuide(null); setDragTodo(null);
              if (id) { addBlock(store, id, atMinutes(date, min, zone), zone); ui.showToast(`${fmtMin(min)}에 시간을 잡았습니다${busyNote(id, min, min + 60)}${clashNote(min, min + 60)}`); }
            }}>
            {Array.from({ length: seg.to - seg.from }, (_, i) => (
              <div key={i} className="tl-hour" data-hour={seg.from + i} style={{ top: i * HOUR_PX }}><span>{String(seg.from + i).padStart(2, '0')}:00</span></div>
            ))}
            {nowMin >= seg.from * 60 && nowMin < seg.to * 60 && <div className="tl-now" style={{ top: ((nowMin - seg.from * 60) / 60) * HOUR_PX }} role="img" aria-label={`현재 시각 ${fmtMin(nowMin)}`} />}
            {guide?.seg === seg.from && <div className="tl-guide" data-testid="drop-guide" style={{ top: ((guide.min - seg.from * 60) / 60) * HOUR_PX }}><span>{fmtMin(guide.min)}</span></div>}
            {live && seg.items.some((p) => p.item.kind === 'block' && p.item.block.id === live.id) && (
              // The held block's new time, read off the hour column while it moves.
              <div className="tl-guide live" style={{ top: ((live.s - seg.from * 60) / 60) * HOUR_PX }}><span>{fmtMin(live.s)}</span></div>
            )}
            {seg.items.map((p) => {
              const isLive = live && p.item.kind === 'block' && live.id === p.item.block.id;
              const s = isLive ? live.s : p.s, e = isLive ? live.e : p.e;
              const top = ((s - seg.from * 60) / 60) * HOUR_PX, height = Math.max(((e - s) / 60) * HOUR_PX - 2, 18);
              const style = { top, height, left: `calc(${gutter}px + (100% - ${gutter}px) * ${p.lane / p.lanes})`, width: `calc((100% - ${gutter}px) / ${p.lanes} - 4px)` };
              const time = `${fmtMin(s)}–${fmtMin(e)}`;
              if (p.item.kind === 'block') {
                const b = p.item.block, todo = p.item.todo;
                return (
                  <div key={key(p.item)} data-block-id={b.id} data-block-todo={todo.id} className={`tl-item block${height < 30 ? ' short' : ''}${capped && e <= nowMin ? ' past' : ''}${p.lanes > 1 ? ' laned' : ''}${todo.status === 'done' ? ' done' : ''}`} style={style} tabIndex={0}
                    title={`${title(p.item)} · ${time}${busyNote(todo.id, s, e) ? ' · Outlook에 바쁨' : ''}`}
                    aria-label={`${title(p.item)} ${time} 시간 블록${busyNote(todo.id, s, e) ? ', Outlook에 바쁨' : ''}${todo.status === 'done' ? ' (완료)' : ''}`}
                    onPointerDown={(ev) => {
                      if ((ev.target as HTMLElement).closest('button')) return;
                      const el = ev.currentTarget, pid = ev.pointerId;
                      const resize = (ev.target as HTMLElement).classList.contains('tl-resize');
                      const x0 = ev.clientX, y0 = ev.clientY; let moved = false;
                      // A finger picks a block up only after a long press, so a swipe that starts on it still scrolls the page.
                      const touch = ev.pointerType === 'touch';
                      let lifted = !touch;
                      const stopScroll = (t: TouchEvent) => t.preventDefault();
                      const lift = () => {
                        lifted = true; el.classList.add('lifted'); navigator.vibrate?.(10);
                        try { el.setPointerCapture(pid); } catch { /* pointer gone */ }
                        document.addEventListener('touchmove', stopScroll, { passive: false });
                      };
                      const hold = touch ? setTimeout(lift, HOLD_MS) : undefined;
                      if (!touch) el.setPointerCapture(pid);
                      const end = () => {
                        clearTimeout(hold); el.classList.remove('lifted'); setLive(null);
                        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', end);
                        document.removeEventListener('touchmove', stopScroll);
                      };
                      const move = (m: PointerEvent) => {
                        if (m.pointerId !== pid) return;
                        if (!lifted) { if (Math.hypot(m.clientX - x0, m.clientY - y0) > SLOP_PX) end(); return; } // a scroll: leave it to the page
                        const d = snap(((m.clientY - y0) / HOUR_PX) * 60);
                        if (Math.abs(m.clientY - y0) > 4) moved = true;
                        setLive(resize ? { id: b.id, s: p.s, e: Math.max(p.s + 15, p.e + d) } : { id: b.id, s: Math.max(0, p.s + d), e: Math.max(0, p.s + d) + (p.e - p.s) });
                      };
                      const up = (m: PointerEvent) => {
                        if (m.pointerId !== pid) return;
                        const wasLifted = lifted; end();
                        const d = snap(((m.clientY - y0) / HOUR_PX) * 60);
                        if (!moved) {
                          if (touch && wasLifted) return; // held without moving: put it back
                          ui.select(todo.id); if (ev.pointerType !== 'mouse') ui.setOpenCard(todo.id); return; // a finger tap opens the to-do
                        }
                        if (resize) { const ne = Math.max(p.s + 15, p.e + d); updateBlock(store, b.id, b.start, atMinutes(date, ne, zone)); ui.showToast(`시간 블록 길이를 바꿨습니다: ${fmtMin(p.s)}–${fmtMin(ne)}${busyNote(todo.id, p.s, ne)}${clashNote(p.s, ne, b.id)}`); }
                        else { const ns = Math.max(0, p.s + d); updateBlock(store, b.id, atMinutes(date, ns, zone), atMinutes(date, ns + (p.e - p.s), zone)); ui.showToast(`시간 블록을 옮겼습니다: ${fmtMin(ns)}–${fmtMin(ns + (p.e - p.s))}${busyNote(todo.id, ns, ns + (p.e - p.s))}${clashNote(ns, ns + (p.e - p.s), b.id)}`); }
                      };
                      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', end);
                    }}
                    onDoubleClick={() => { ui.select(todo.id); ui.setOpenCard(todo.id); }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Backspace' || ev.key === 'Delete') { ev.preventDefault(); ev.stopPropagation(); deleteBlock(store, b.id); ui.showToast('시간 블록을 지웠습니다'); return; }
                      if (ev.key === 'Enter') { ev.preventDefault(); ui.select(todo.id); ui.setOpenCard(todo.id); return; }
                      // ↑↓ move by 15 minutes; with Shift they change the end (length).
                      if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
                      ev.preventDefault(); ev.stopPropagation();
                      const d = ev.key === 'ArrowUp' ? -15 : 15;
                      refocus.current = b.id;
                      if (ev.shiftKey) { const ne = Math.max(p.s + 15, p.e + d); updateBlock(store, b.id, b.start, atMinutes(date, ne, zone)); ui.showToast(`시간 블록 길이를 바꿨습니다: ${fmtMin(p.s)}–${fmtMin(ne)}${busyNote(todo.id, p.s, ne)}${clashNote(p.s, ne, b.id)}`); }
                      else { const ns = Math.min(Math.max(0, p.s + d), 1440 - (p.e - p.s)); updateBlock(store, b.id, atMinutes(date, ns, zone), atMinutes(date, ns + (p.e - p.s), zone)); ui.showToast(`시간 블록을 옮겼습니다: ${fmtMin(ns)}–${fmtMin(ns + (p.e - p.s))}${busyNote(todo.id, ns, ns + (p.e - p.s))}${clashNote(ns, ns + (p.e - p.s), b.id)}`); }
                    }}>
                    <span className="tl-time">{fmtMin(s)}</span><span className="tl-title">{title(p.item)}</span>
                    {busyNote(todo.id, s, e) && <span className="tl-tag busy" aria-hidden>바쁨</span>}
                    <button className="tl-x" aria-label="시간 블록 지우기" title="시간 블록 지우기 (Delete)" onClick={() => { deleteBlock(store, b.id); ui.showToast('시간 블록을 지웠습니다'); }}><XIcon /></button>
                    <div className="tl-resize" aria-hidden />
                  </div>
                );
              }
              const ext = p.item.kind === 'external';
              const ev = p.item.event;
              return (
                <button key={key(p.item)} className={`tl-item ${ext ? 'external' : 'event'}${height < 30 ? ' short' : ''}${capped && e <= nowMin ? ' past' : ''}${p.lanes > 1 ? ' laned' : ''}`} style={style} title={`${ev.title} · ${time}${ext ? ` · ${externalSourceLabel(ev.id)}` : ''}`}
                  aria-label={`${ev.title} ${time}${ext ? ` ${externalSourceLabel(ev.id)}` : ''}`}
                  onClick={() => (ext ? cal.showExternal(ev.id) : cal.openEvent(ev.id))}>
                  <span className="tl-time">{fmtMin(s)}</span><span className="tl-title">{ev.title}</span>
                  {ext && <span className="tl-tag">{externalSourceLabel(ev.id)}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      </div>
      {capped && below > 0 && (
        <button type="button" className="tl-more" style={dragging ? { visibility: 'hidden' } : undefined} onClick={() => scroller.current?.scrollBy({ top: scroller.current.clientHeight - 40, behavior: 'smooth' })}>아래에 일정 {below}개 더</button>
      )}
    </section>
  );
}

const pad = (h: number) => String(h).padStart(2, '0');

/** Full-day items (all-day events) as a slim row of pills above the timeline. */
export function AllDayRow({ items }: { items: TimelineItem[] }) {
  const cal = useCalendar();
  if (!items.length) return null;
  return (
    <div className="allday" aria-label="종일 일정">
      {items.map((i) => i.kind === 'block' ? null : (
        <button key={key(i)} className={`allday-pill ${i.kind}`} title={i.kind === 'external' ? `${i.event.title} · ${externalSourceLabel(i.event.id)}` : i.event.title} onClick={() => (i.kind === 'external' ? cal.showExternal(i.event.id) : cal.openEvent(i.event.id))}>
          {i.event.title}{i.kind === 'external' && <span className="tl-tag">{externalSourceLabel(i.event.id)}</span>}
        </button>
      ))}
    </div>
  );
}
