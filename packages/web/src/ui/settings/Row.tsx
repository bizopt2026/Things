import { useEffect, useId, useState, type ReactNode } from 'react';
import { ChevronRight } from '../icons';

export type Tone = 'idle' | 'local' | 'error' | 'offline' | 'syncing';

/** A titled group of settings rows. */
export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="set-group">
      <h2>{title}</h2>
      <div className="set-list">{children}</div>
    </div>
  );
}

type RowProps = {
  title: string;
  /** One line under the title: the current state, or what the row does. */
  status?: ReactNode;
  /** A colored dot before the status (sync-dot colors). */
  tone?: Tone;
  /** role="status" name for the status line. */
  statusLabel?: string;
  /** Controls on the right of the row. */
  action?: ReactNode;
  /** Detail shown under the head: always, or behind a disclosure when `collapsible`. */
  children?: ReactNode;
  collapsible?: boolean;
  /** Opens a collapsible row when its data first arrives (e.g. not connected yet, or an error). */
  openWhen?: boolean | null;
  muted?: boolean;
};

/** One settings row: title and state on the left, the main action on the right, details below. */
export function Row({ title, status, tone, statusLabel, action, children, collapsible, openWhen, muted }: RowProps) {
  const id = useId();
  const [open, setOpen] = useState<boolean | null>(null);
  // Decide once, when the row knows its state: a row that needs setup starts open, a healthy one starts closed.
  useEffect(() => { if (open === null && openWhen != null) setOpen(openWhen); }, [open, openWhen]);
  const shown = !collapsible || !!open;
  return (
    <section className={`set-row${muted ? ' is-muted' : ''}${collapsible ? ' is-collapsible' : ''}${shown && children ? ' is-open' : ''}`} aria-label={title}>
      <div className="set-row-head">
        <div className="set-row-main">
          <h3 className="set-row-title">
            {collapsible
              ? <button type="button" className="set-row-toggle" aria-expanded={!!open} aria-controls={id} onClick={() => setOpen(!open)}>{title}</button>
              : title}
          </h3>
          {status != null && (
            <p className="set-row-status" role={statusLabel ? 'status' : undefined} aria-label={statusLabel}>
              {tone && <span className={`sync-dot ${tone}`} aria-hidden />}<span>{status}</span>
            </p>
          )}
        </div>
        {action && <div className="set-row-action">{action}</div>}
        {collapsible && <ChevronRight className="icon set-row-chevron" />}
      </div>
      {children && shown && <div className="set-row-body" id={id}>{children}</div>}
    </section>
  );
}

/** A labelled part of an open row's details. */
export function Block({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="set-block">
      {title && <h4>{title}</h4>}
      {children}
    </div>
  );
}
