import type { HTMLAttributes, ReactNode } from "react";

export function TableWrap({ className = "", children, ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div className={`ui-table-wrap table-wrap ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

export function DataTable({ className = "", children, ...props }: HTMLAttributes<HTMLTableElement> & { children: ReactNode }) {
  return (
    <table className={`ui-table ${className}`.trim()} {...props}>
      {children}
    </table>
  );
}