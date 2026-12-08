import { useEffect, useRef, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { useBackdropClose } from '../backdrop';
import { finePointer } from '../pickers/Popover';

/** Centered modal sheet: Escape or a click on the backdrop closes it; focus moves inside on open. */
export function Sheet({ label, onClose, children, className = '', focusSelf = false }: { label: string; onClose(): void; children: ReactNode; className?: string; /** Read-only sheets: focus the sheet, so it opens at its top. */ focusSelf?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const backdrop = useBackdropClose(onClose);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    // A finger: focus the sheet itself, so no date wheel or keyboard pops up and no option looks pre-chosen.
    // A sheet with nothing to type into (e.g. the shortcuts list) takes focus itself, so Escape reaches its handler.
    const first = finePointer() && !focusSelf ? ref.current?.querySelector<HTMLElement>('input, select, textarea, button') : null;
    (first ?? ref.current)?.focus();
    return () => prev?.focus?.();
  }, []);
  return (
    <div className="sheet-backdrop" {...backdrop}>
      <motion.div ref={ref} className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
        {children}
      </motion.div>
    </div>
  );
}
