import type { ReactNode } from 'react';
import { CircleHelp, Wifi, WifiOff } from 'lucide-react';

export function StatusPill({ connected, label }: { connected: boolean; label?: string }) {
  return (
    <span className={`status-pill ${connected ? 'is-online' : 'is-offline'}`}>
      {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
      <span>{label ?? (connected ? 'Pont local connecté' : 'Pont local hors ligne')}</span>
    </span>
  );
}

export function PageHeading({ eyebrow, title, description, action }: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action ? <div className="heading-action">{action}</div> : null}
    </div>
  );
}

export function SectionCard({ title, subtitle, action, children, className = '' }: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`surface section-card ${className}`}>
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="empty-state">
      <span className="empty-icon"><CircleHelp size={22} /></span>
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}
