import type { ReactNode } from 'react';
import { BoxIcon, CalendarIcon, InboxIcon, LayersIcon, LogbookIcon, StarIcon } from './icons';

export interface NavItem { path: string; label: string; icon: ReactNode; key: 'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday' | 'logbook' | 'week' }
export const NAV: NavItem[] = [
  { key: 'inbox', path: '/inbox', label: 'Inbox', icon: <InboxIcon style={{ color: '#4a90e2' }} /> },
  { key: 'today', path: '/today', label: 'Today', icon: <StarIcon style={{ color: 'var(--star)' }} /> },
  { key: 'upcoming', path: '/upcoming', label: 'Upcoming', icon: <CalendarIcon style={{ color: '#e5484d' }} /> },
  { key: 'anytime', path: '/anytime', label: 'Anytime', icon: <LayersIcon style={{ color: '#3aa99f' }} /> },
  { key: 'someday', path: '/someday', label: 'Someday', icon: <BoxIcon style={{ color: '#c9a56a' }} /> },
  { key: 'logbook', path: '/logbook', label: 'Logbook', icon: <LogbookIcon style={{ color: '#34a853' }} /> },
  { key: 'week', path: '/week', label: 'Week', icon: <CalendarIcon style={{ color: '#8e6cd8' }} /> },
];
