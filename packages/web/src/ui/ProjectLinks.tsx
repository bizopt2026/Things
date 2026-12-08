import type { Project } from '@todo/core';
import { useReplica } from '../store/useStore';
import { Link } from './Router';
import { FlagIcon, PieIcon } from './icons';
import { projectProgress } from './lists';
import { deadlineLabel, useCtx } from './time';

/** Projects as list rows: progress pie, title, and the deadline flag (red when soon or overdue). */
export function ProjectLinks({ projects, label, deadlineText }: { projects: Project[]; label: string; /** Replaces the deadline's date text, e.g. 이날 under that very day. */ deadlineText?: string }) {
  const s = useReplica().state; const ctx = useCtx();
  if (!projects.length) return null;
  return (
    <nav className="side-group project-links" aria-label={label}>
      {projects.map((p) => {
        const d = p.deadline ? deadlineLabel(p.deadline, ctx) : null;
        const text = deadlineText ?? d?.text;
        return (
          <Link key={p.id} to={`/project/${p.id}`} className="side-item"><PieIcon value={projectProgress(s, p.id)} /><span>{p.title || '새 프로젝트'}</span>
            {d && <span className={`deadline ${d.state}`} aria-label={`마감 ${text}`}><FlagIcon aria-hidden />{text}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
