import type { ReactNode } from 'react';
import { BoxIcon, CalendarIcon, InboxIcon, LayersIcon, LogbookIcon, StarIcon } from './icons';

export interface NavItem { path: string; label: string; icon: ReactNode; key: 'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday' | 'logbook' | 'week' }
export const NAV: NavItem[] = [
  { key: 'inbox', path: '/inbox', label: '수신함', icon: <InboxIcon /> },
  { key: 'today', path: '/today', label: '오늘', icon: <StarIcon style={{ color: 'var(--star)' }} /> },
  { key: 'upcoming', path: '/upcoming', label: '예정', icon: <CalendarIcon /> },
  { key: 'anytime', path: '/anytime', label: '언제든지', icon: <LayersIcon /> },
  { key: 'someday', path: '/someday', label: '언젠가', icon: <BoxIcon /> },
  { key: 'logbook', path: '/logbook', label: '완료 기록', icon: <LogbookIcon /> },
  { key: 'week', path: '/week', label: '주간', icon: <CalendarIcon /> },
];
/** The order the sidebar shows (and Alt+1…7 follows). */
export const SIDEBAR_NAV: NavItem[] = ['inbox', 'today', 'upcoming', 'week', 'anytime', 'someday', 'logbook'].map((k) => NAV.find((n) => n.key === k)!);
