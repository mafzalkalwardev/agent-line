import type { HTMLAttributes, ReactNode } from "react";

export function Stack({
  className = "",
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div className={`ui-stack stack ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}