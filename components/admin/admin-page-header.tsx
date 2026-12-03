import type { ReactNode } from "react";

export function AdminPageHeader({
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
    <header className={`admin-page-header ${tight ? "admin-page-header-tight" : ""}`}>
      <div className="admin-page-header-main">
        <h1 className="display">{title}</h1>
        {actions ? <div className="admin-page-actions">{actions}</div> : null}
      </div>
      {description ? <p className="hint admin-page-desc">{description}</p> : null}
    </header>
  );
}