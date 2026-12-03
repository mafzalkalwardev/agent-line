"use client";

import type { ReactNode } from "react";

export function RecentCallRow({
  number,
  duration,
  time,
  badge,
  onClick,
}: {
  number: string;
  duration: string;
  time: ReactNode;
  badge: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="recent-call-row recent-call-row-top">
        <span className="recent-call-number" title={number}>
          {number}
        </span>
        <span className="recent-call-duration text-nowrap">{duration}</span>
      </div>
      <div className="recent-call-row recent-call-row-bottom">
        <span className="recent-call-time text-nowrap">{time}</span>
        <span className="recent-call-badge">{badge}</span>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" className="recent-call-item" onClick={onClick}>
        {body}
      </button>
    );
  }

  return <div className="recent-call-item">{body}</div>;
}