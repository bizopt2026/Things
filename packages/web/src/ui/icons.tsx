import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const, className: 'icon', 'aria-hidden': true, ...p });

export const InboxIcon = (p: P) => <svg {...base(p)}><path d="M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="M4 13h4.5l1 2h5l1-2H20" /></svg>;
export const StarIcon = (p: P) => <svg {...base(p)} fill="currentColor" stroke="none"><path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.6l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" /></svg>;
export const MoonIcon = (p: P) => <svg {...base(p)} fill="currentColor" stroke="none"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>;
export const CalendarIcon = (p: P) => <svg {...base(p)}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>;
export const LayersIcon = (p: P) => <svg {...base(p)}><path d="M12 4l8 4-8 4-8-4z" /><path d="M4 12l8 4 8-4M4 16l8 4 8-4" /></svg>;
export const BoxIcon = (p: P) => <svg {...base(p)}><path d="M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" /><path d="M3 5h18v3H3zM10 12h4" /></svg>;
/** An Area: a cube (a box is Someday's). */
export const AreaIcon = (p: P) => <svg {...base(p)}><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></svg>;
export const LogbookIcon = (p: P) => <svg {...base(p)}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></svg>;
export const CheckIcon = (p: P) => <svg {...base(p)} strokeWidth={3}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
export const FlagIcon = (p: P) => <svg {...base(p)}><path d="M5 21V4h11l-2 4 2 4H5" /></svg>;
export const NoteIcon = (p: P) => <svg {...base(p)}><path d="M6 4h9l3 3v13H6z" /><path d="M9 11h6M9 15h4" /></svg>;
export const RepeatIcon = (p: P) => <svg {...base(p)}><path d="M17 3l3 3-3 3" /><path d="M4 12V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3" /><path d="M20 12v3a3 3 0 0 1-3 3H4" /></svg>;
export const ListIcon = (p: P) => <svg {...base(p)}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r=".8" /><circle cx="4.5" cy="12" r=".8" /><circle cx="4.5" cy="18" r=".8" /></svg>;
export const TagIcon = (p: P) => <svg {...base(p)}><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.2" /></svg>;
export const PlusIcon = (p: P) => <svg {...base(p)} strokeWidth={2.2}><path d="M12 5v14M5 12h14" /></svg>;
export const GearIcon = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
export const ChevronLeft = (p: P) => <svg {...base(p)} strokeWidth={2.4}><path d="M15 5l-7 7 7 7" /></svg>;
export const XIcon = (p: P) => <svg {...base(p)} strokeWidth={2.2}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const ClockIcon = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>;
export const LinkIcon = (p: P) => <svg {...base(p)}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>;
export const ChecklistIcon = (p: P) => <svg {...base(p)}><path d="M4 7l1.5 1.5L8 6M4 13l1.5 1.5L8 12" /><path d="M11 7h9M11 13h9M11 19h9" /></svg>;
export const TrashIcon = (p: P) => <svg {...base(p)}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;
export const MoveIcon = (p: P) => <svg {...base(p)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
export const PieIcon = ({ value }: { value: number }) => {
  // Ring + a faint inner disc that the done share fills, with a gap between them, so even 0% reads as a progress pie, not a radio button.
  const r = 4.75, v = Math.max(0, Math.min(100, value));
  return (
    <svg className="pie" viewBox="0 0 16 16" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={`진행률 ${v}%`}>
      <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" opacity=".8" />
      <circle cx="8" cy="8" r={r} fill="currentColor" opacity=".12" />
      {v > 0 && (v >= 100
        ? <circle cx="8" cy="8" r={r} fill="currentColor" />
        : <circle cx="8" cy="8" r={r / 2} fill="none" stroke="currentColor" strokeWidth={r} strokeDasharray={`${(v / 100) * Math.PI * r} ${2 * Math.PI * r}`} transform="rotate(-90 8 8)" />)}
    </svg>
  );
};
export const MoreIcon = (p: P) => <svg {...base(p)}><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></svg>;
export const ChevronRight = (p: P) => <svg {...base(p)} strokeWidth={2.4}><path d="M9 5l7 7-7 7" /></svg>;
