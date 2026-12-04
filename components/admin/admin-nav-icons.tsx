/** Small inline nav icons (no external icon package). */
const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75, "aria-hidden": true as const };

export function IconOverview() {
  return (
    <svg {...common}><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="5" rx="1.5" /><rect x="13" y="11" width="8" height="10" rx="1.5" /><rect x="3" y="14" width="8" height="7" rx="1.5" /></svg>
  );
}
export function IconAgents() {
  return (
    <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.5" /><path d="M14 20c.5-2.5 2.2-4 5-4" /></svg>
  );
}
export function IconSim() {
  return (
    <svg {...common}><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M9 6h6M9 10h6" /></svg>
  );
}
export function IconGateway() {
  return (
    <svg {...common}><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4M7 9h.01M11 9h.01M15 9h.01M7 13h10" /></svg>
  );
}
export function IconConnection() {
  return (
    <svg {...common}><path d="M8 12h8M4 8v8a2 2 0 002 2h12a2 2 0 002-2V8a2 2 0 00-2-2H6a2 2 0 00-2 2z" /></svg>
  );
}
export function IconReports() {
  return (
    <svg {...common}><path d="M5 19V9M12 19V5M19 19v-7" /></svg>
  );
}
export function IconDesk() {
  return (
    <svg {...common}><circle cx="12" cy="12" r="8" /><path d="M12 8v5l3 2" /></svg>
  );
}
export function IconHistory() {
  return (
    <svg {...common}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>
  );
}
export function IconAudit() {
  return (
    <svg {...common}><path d="M6 4h9l3 3v13H6z" /><path d="M9 11h6M9 15h6" /></svg>
  );
}
export function IconCustomers() {
  return (
    <svg {...common}><path d="M4 6h16M4 12h10M4 18h14" /></svg>
  );
}
export function IconSetupGuide() {
  return (
    <svg {...common}><path d="M8 4h8M6 4v16h12V8l-4-4H6z" /><path d="M10 12h6M10 16h6" /></svg>
  );
}
