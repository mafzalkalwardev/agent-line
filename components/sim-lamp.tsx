"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

const edgeColor: Record<string, string> = {
  idle: "var(--line)",
  ringing: "var(--lamp)",
  busy: "var(--accent)",
};

export function SimLamp({
  state,
  mine,
  slot,
  children,
}: {
  state: string;
  mine: boolean;
  slot: number;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() === true;
  return (
    <motion.article
      className={`lamp ${state}${mine ? " mine" : ""}`}
      layout="position"
      initial={false}
      animate={{ borderLeftColor: edgeColor[state] ?? edgeColor.idle }}
      transition={{ duration: reduce ? 0 : 0.25, ease: [0.22, 1, 0.36, 1] }}
      aria-current={mine ? "true" : undefined}
      data-slot={slot}
    >
      {children}
    </motion.article>
  );
}