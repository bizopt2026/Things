import { describe, expect, it } from 'vitest';
import { DEFAULT_WORK_HOURS, type CalendarEvent } from '@todo/core';
import { marksOutlookBusy, type OutlookStatus } from '../src/sync/outlook';

const zone = 'Asia/Seoul';
const ev = (start: string, end: string): CalendarEvent =>
  ({ id: 'new', title: '', notes: '', alertMinutes: null, outlookBusy: 'auto', allDay: false, start: `${start}+09:00[${zone}]`, end: `${end}+09:00[${zone}]` });
const linked: OutlookStatus = { graphConfigured: true, level: 2, status: 'ok', lastImport: null, lastError: null, canWrite: true, settings: { workHours: DEFAULT_WORK_HOURS, busySubject: '바쁨' } };
const tue15 = ev('2026-12-08T15:00:00', '2026-12-08T16:00:00');

describe('marksOutlookBusy (quick entry disclosure)', () => {
  it('is true for a work-hours event when Outlook is linked', () => expect(marksOutlookBusy(linked, false, tue15, zone, true)).toBe(true));
  it('is false outside work hours', () => expect(marksOutlookBusy(linked, false, ev('2026-12-08T19:00:00', '2026-12-08T20:00:00'), zone, true)).toBe(false));
  it('is false on a weekend', () => expect(marksOutlookBusy(linked, false, ev('2026-12-12T14:00:00', '2026-12-12T15:00:00'), zone, true)).toBe(false));
  it('is false when Outlook is not linked here', () => {
    expect(marksOutlookBusy(null, false, tue15, zone, true)).toBe(false);
    expect(marksOutlookBusy({ ...linked, level: null }, false, tue15, zone, true)).toBe(false);
  });
  it('is false for a non-업무 item unless set to always', () => {
    expect(marksOutlookBusy(linked, false, tue15, zone, false)).toBe(false);
    expect(marksOutlookBusy(linked, false, { ...tue15, outlookBusy: 'on' }, zone, false)).toBe(true);
  });
  it('is true when the Windows app writes busy from desktop Outlook', () => expect(marksOutlookBusy(null, true, tue15, zone, true)).toBe(true));
});
