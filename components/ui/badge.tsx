import type { HTMLAttributes, ReactNode } from "react";

type Tone = "neutral" | "success" | "warn" | "accent" | "danger";

export function Badge({
  tone = "neutral",
  className = "",
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone; children: ReactNode }) {
  const toneClass =
    tone === "success"
      ? "ui-badge--success"
      : tone === "warn"
        ? "ui-badge--warn"
        : tone === "accent"
          ? "ui-badge--accent"
          : tone === "danger"
            ? "ui-badge--danger"
            : "";
  return (
    <span className={`ui-badge status-chip ${toneClass} ${className}`.trim()} {...props}>
      {children}
    </span>
  );
}