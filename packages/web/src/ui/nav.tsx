import type { ReactNode } from 'react';
import { BoxIcon, CalendarIcon, InboxIcon, LayersIcon, LogbookIcon, StarIcon } from './icons';

export interface NavItem { path: string; label: string; icon: ReactNode; key: 'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday' | 'logbook' | 'week' }
export const NAV: NavItem[] = [
  { key: 'inbox', path: '/inbox', label: '수신함', icon: <InboxIcon style={{ color: '#4a90e2' }} /> },
  { key: 'today', path: '/today', label: '오늘', icon: <StarIcon style={{ color: 'var(--star)' }} /> },
  { key: 'upcoming', path: '/upcoming', label: '예정', icon: <CalendarIcon style={{ color: 'var(--due)' }} /> },
  { key: 'anytime', path: '/anytime', label: '언제든지', icon: <LayersIcon style={{ color: '#3aa99f' }} /> },
  { key: 'someday', path: '/someday', label: '언젠가', icon: <BoxIcon style={{ color: 'var(--someday)' }} /> },
  { key: 'logbook', path: '/logbook', label: '완료 기록', icon: <LogbookIcon style={{ color: '#34a853' }} /> },
  { key: 'week', path: '/week', label: '주간', icon: <CalendarIcon style={{ color: '#8e6cd8' }} /> },
];
/** The order the sidebar shows (and Alt+1…7 follows). */
export const SIDEBAR_NAV: NavItem[] = ['inbox', 'today', 'upcoming', 'week', 'anytime', 'someday', 'logbook'].map((k) => NAV.find((n) => n.key === k)!);
