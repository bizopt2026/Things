import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover } from './pickers/Popover';
import { Sheet } from './today/Sheet';
import { MoreIcon } from './icons';

/** A name typed in place: saved on Enter or on leaving the field; Escape puts the old name back. */
export function NameInput({ label, placeholder, value, onSave, className = 'name-input', autoFocus }:
  { label: string; placeholder: string; value: string; onSave(v: string): void; className?: string; autoFocus?: boolean }) {
  return (
    <input key={value} className={className} aria-label={label} placeholder={placeholder} defaultValue={value} autoFocus={autoFocus}
      onBlur={(e) => { const v = e.target.value.trim(); if (v !== value.trim()) onSave(v); }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { (e.target as HTMLInputElement).value = value; (e.target as HTMLInputElement).blur(); }
      }} />
  );
}

export interface MenuItem { label: string; danger?: boolean; run(): void }
/** A "⋯" button that opens a short list of actions. */
export function PageMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) list.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus(); }, [open]);
  const move = (d: number) => {
    const els = [...(list.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    els[(i + d + els.length) % els.length]?.focus();
  };
  return (
    <span className="page-menu">
      <button className="icon-btn" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><MoreIcon /></button>
      {open && (
        <Popover label={label} onClose={() => setOpen(false)} style={{ right: 0, top: '100%', minWidth: 180 }}>
          <div ref={list} role="menu" aria-label={label} className="popover-list menu-list"
            onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } }}>
            {items.map((i) => (
              <button key={i.label} role="menuitem" className={`popover-item ${i.danger ? 'danger' : ''}`} onClick={() => { setOpen(false); i.run(); }}>{i.label}</button>
            ))}
          </div>
        </Popover>
      )}
    </span>
  );
}

/** Asks before something that cannot be undone. */
export function ConfirmSheet({ label, children, action, onConfirm, onClose }: { label: string; children: ReactNode; action: string; onConfirm(): void; onClose(): void }) {
  return (
    <Sheet label={label} onClose={onClose} className="confirm-sheet">
      <h2 className="sheet-title">{label}</h2>
      <p className="confirm-text">{children}</p>
      <div className="sheet-actions">
        <button className="" onClick={onClose}>취소</button>
        <button className="danger solid" onClick={() => { onClose(); onConfirm(); }}>{action}</button>
      </div>
    </Sheet>
  );
}
