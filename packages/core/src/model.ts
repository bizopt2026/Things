import type { Temporal } from '@js-temporal/polyfill';
import type { DateStr, Deadline, ZonedStr } from './time';
import type { TodoRepeat, EventRepeat } from './recurrence';

export type Id = string;
export type Status = 'open' | 'done' | 'canceled';
export type When =
  | { kind: 'none' }
  | { kind: 'date'; date: DateStr; evening: boolean }
  | { kind: 'someday' }
  /** 언제든지 without a project or area: out of 수신함, listed under 언제든지. */
  | { kind: 'anytime' };
export type Location =
  | { kind: 'inbox' }
  | { kind: 'area'; areaId: Id }
  | { kind: 'project'; projectId: Id; headingId?: Id };
export interface Area { id: Id; title: string; order: string; tagIds: Id[]; trashedAt?: ZonedStr }
export interface Project {
  id: Id; title: string; notes: string; areaId?: Id; when: When; deadline?: Deadline;
  tagIds: Id[]; status: Status; order: string; completedAt?: ZonedStr; trashedAt?: ZonedStr;
}
export interface Heading { id: Id; projectId: Id; title: string; order: string; archived: boolean; trashedAt?: ZonedStr }
export interface ChecklistItem { id: Id; title: string; done: boolean; order: string }
export interface Link { url: string; title: string }
export interface Todo {
  id: Id; title: string; notes: string; location: Location; when: When; deadline?: Deadline;
  tagIds: Id[]; checklist: ChecklistItem[]; reminders: ZonedStr[]; repeat?: TodoRepeat;
  status: Status; completedAt?: ZonedStr; order: string; links: Link[];
  /** Set when moved to Trash (a soft delete, so it syncs and can be undone). */
  trashedAt?: ZonedStr;
}
export interface Tag { id: Id; title: string; parentId?: Id; shortcut?: string; trashedAt?: ZonedStr }
export type OutlookBusy = 'auto' | 'on' | 'off';
export interface CalendarEvent {
  id: Id; title: string; start: ZonedStr; end: ZonedStr; allDay: boolean; location?: string;
  notes: string; repeat?: EventRepeat; alertMinutes: number | null; outlookBusy: OutlookBusy;
  /** The area the event belongs to (e.g. 업무): with outlookBusy 'auto', only work-area events are mirrored as busy. Null once cleared. */
  areaId?: Id | null;
  /** Soft delete, so deleting is undoable and syncs. */
  trashedAt?: ZonedStr;
}
export interface TimeBlock { id: Id; todoId: Id; start: ZonedStr; end: ZonedStr; trashedAt?: ZonedStr }
export interface ExternalEvent { id: Id; title: string; start: ZonedStr; end: ZonedStr; allDay: boolean; location?: string;
  /** Device-written opt-in/out of an Outlook "busy" placeholder (Kakao rows only); absent means 'auto'. */
  outlookBusy?: OutlookBusy }
export interface State {
  areas: Area[]; projects: Project[]; headings: Heading[]; todos: Todo[]; tags: Tag[];
  events: CalendarEvent[]; blocks: TimeBlock[]; external: ExternalEvent[];
}
export interface Ctx { now: Temporal.Instant; zone: string }
