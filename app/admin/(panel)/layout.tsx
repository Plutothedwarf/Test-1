import Sidebar from "@/components/Sidebar";
import { requireAdmin } from "@/lib/server/auth";
import { getSettings } from "@/lib/server/settings";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const s = await getSettings();
  const items = [
    { href: "/admin", label: "Dashboard" },
    { href: "/admin/registrations", label: "Registrations" },
    { href: "/admin/committees", label: `${s.label_committee}s and ${s.label_portfolio}s` },
    { href: "/admin/waves", label: "Waves" },
    { href: "/admin/allocation", label: "Allocation" },
    { href: "/admin/emails", label: "Emails" },
    { href: "/admin/team", label: "Team and Leaderboard" },
    { href: "/admin/settings", label: "Settings" },
    { href: "/admin/audit", label: "Audit log" },
    { href: "/admin/tools", label: "Tools" },
  ];
  return (
    <div className="md:flex">
      <Sidebar items={items} adminEmail={admin.email} eventName={s.event_name} />
      <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
    </div>
  );
}
