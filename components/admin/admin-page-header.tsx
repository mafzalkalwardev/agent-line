import type { ReactNode } from "react";

export function AdminPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="admin-page-header">
      <div>
        <h1 className="display">{title}</h1>
        {description ? <p className="hint">{description}</p> : null}
      </div>
      {actions ? <div className="row admin-page-actions">{actions}</div> : null}
    </header>
  );
}