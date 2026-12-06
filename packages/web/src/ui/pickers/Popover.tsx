import { useEffect, useRef, type ReactNode } from 'react';

/** Mouse or trackpad (not a finger): fields may take focus on open without popping the on-screen keyboard. */
export const finePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

/** Floating panel anchored inside its positioned parent (a bottom sheet on narrow screens); closes on outside pointer-down. */
export function Popover({ onClose, children, label, style }: { onClose(): void; children: ReactNode; label: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const t = setTimeout(() => document.addEventListener('pointerdown', on, true));
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', on, true); };
  }, [onClose]);
  // Keep the whole panel on screen: its time field and clear button sit at the bottom.
  useEffect(() => { ref.current?.scrollIntoView?.({ block: 'nearest' }); }, []);
  return (
    <>
      <div className="popover-scrim" aria-hidden />
      <div ref={ref} className="popover" role="dialog" aria-label={label} style={style}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        {children}
      </div>
    </>
  );
}
