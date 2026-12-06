import type { DateStr, Deadline, ZonedStr } from './time';

export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly';
export interface DeadlineOffset { days: number; time?: string /* "HH:MM" */ }
export type TodoRepeat =
  | { mode: 'schedule'; freq: Freq; interval: number; weekdays?: number[]; monthDay?: number; deadlineOffset?: DeadlineOffset }
  | { mode: 'afterCompletion'; unit: 'day' | 'week' | 'month'; amount: number; deadlineOffset?: DeadlineOffset };
export interface EventRepeat { freq: Freq; interval: number }
export type { DateStr, Deadline, ZonedStr };
