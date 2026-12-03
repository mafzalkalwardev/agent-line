import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
  tight,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  tight?: boolean;
}) {
  return (
    <header className={`page-header ${tight ? "page-header-tight" : ""}`}>
      <div className="page-header-text">
        <h1 className="display">{title}</h1>
        {description ? <p className="hint page-header-desc">{description}</p> : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </header>
  );
}