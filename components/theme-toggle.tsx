"use client";

import { useEffect, useState } from "react";
import { applyTheme, readTheme, type ThemeMode } from "@/lib/theme";

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>("dark");

  useEffect(() => {
    setTheme(readTheme());
  }, []);

  function pick(next: ThemeMode) {
    if (next === theme) return;
    applyTheme(next);
    setTheme(next);
  }

  return (
    <div className="theme-switch" role="group" aria-label="Color theme">
      <button
        type="button"
        className="theme-switch-option"
        aria-pressed={theme === "light"}
        onClick={() => pick("light")}
      >
        Light
      </button>
      <button
        type="button"
        className="theme-switch-option"
        aria-pressed={theme === "dark"}
        onClick={() => pick("dark")}
      >
        Dark
      </button>
    </div>
  );
}