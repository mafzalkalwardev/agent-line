"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdminUserMenu } from "./admin-user-menu";
import type { AgentUser } from "../api";
import {
  IconAgents,
  IconConnection,
  IconCustomers,
  IconHistory,
  IconAudit,
  IconOverview,
  IconDesk,
  IconReports,
  IconSim,
  IconGateway,
  IconSetupGuide,
} from "./admin-nav-icons";

const links = [
  { href: "/admin/overview", label: "Overview", Icon: IconOverview },
  { href: "/admin/agents", label: "Agents", Icon: IconAgents },
  { href: "/admin/sim-lines", label: "SIM lines", Icon: IconSim },
  { href: "/admin/gateway-phones", label: "Gateway phones", Icon: IconGateway },
  { href: "/admin/connection", label: "Connection", Icon: IconConnection },
  { href: "/admin/setup-guide", label: "Setup guide", Icon: IconSetupGuide },
  { href: "/admin/reports", label: "Reports", Icon: IconReports },
  { href: "/admin/desk", label: "Desk time", Icon: IconDesk },
  { href: "/admin/call-history", label: "Call history", Icon: IconHistory },
  { href: "/admin/audit", label: "Audit", Icon: IconAudit },
  { href: "/admin/customers", label: "Customers", Icon: IconCustomers },
];

export function AdminSidebar({ user, onSignOut }: { user: AgentUser; onSignOut: () => void }) {
  const pathname = usePathname();
  return (
    <aside className="admin-sidebar panel" aria-label="Admin navigation">
      <p className="admin-sidebar-title display">Agent Line</p>
      <nav className="admin-sidebar-nav">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={`admin-sidebar-link ${pathname === link.href || (link.href !== "/admin/overview" && pathname?.startsWith(link.href)) ? "is-active" : ""}`}
            aria-current={pathname === link.href ? "page" : undefined}
          >
            <link.Icon />
            <span>{link.label}</span>
          </Link>
        ))}
      </nav>
      <div className="admin-sidebar-foot">
        <AdminUserMenu user={user} onSignOut={onSignOut} />
      </div>
    </aside>
  );
}
