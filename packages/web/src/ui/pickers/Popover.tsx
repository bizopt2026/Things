import { useEffect, useRef, type ReactNode } from 'react';

/** Floating panel anchored inside its positioned parent; closes on outside pointer-down. */
export function Popover({ onClose, children, label, style }: { onClose(): void; children: ReactNode; label: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const t = setTimeout(() => document.addEventListener('pointerdown', on, true));
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', on, true); };
  }, [onClose]);
  return (
    <div ref={ref} className="popover" role="dialog" aria-label={label} style={style}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      {children}
    </div>
  );
}
