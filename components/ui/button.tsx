import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost" | "answer";
type Size = "md" | "lg";

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; children: ReactNode }) {
  const classes = [
    "ui-btn",
    variant === "primary" || variant === "answer" ? "primary answer" : "",
    variant === "danger" ? "danger" : "",
    variant === "ghost" ? "btn-quiet text-button" : "",
    variant === "secondary" ? "btn-quiet" : "",
    size === "lg" ? "btn-lg" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button type="button" className={classes} {...props}>
      {children}
    </button>
  );
}