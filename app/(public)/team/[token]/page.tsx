import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/server/supabase";
import { getSettings, siteUrl } from "@/lib/server/settings";
import { referralStats } from "@/lib/server/team";
import CopyButton from "@/components/CopyButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function TeamMemberPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{16,64}$/.test(token)) notFound();
  const { data: member } = await db().from("team_members").select("name, referral_code, active").eq("token", token).maybeSingle();
  if (!member) notFound();
  const [s, stats] = await Promise.all([getSettings(), referralStats()]);
  const mine = stats.get(member.referral_code) ?? { total: 0, paid: 0, allocated: 0 };
  const link = `${siteUrl()}/?ref=${member.referral_code}`;

  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-8">
      <header className="text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{s.event_name}</p>
        <h1>Hi {member.name}</h1>
        {!member.active && <p className="text-sm text-amber-700">Your referral code is currently inactive.</p>}
      </header>
      <section className="card space-y-2">
        <h2>Your referral link</h2>
        <code className="block break-all rounded bg-slate-50 p-2 text-sm">{link}</code>
        <CopyButton text={link} label="Copy link" />
        <p className="help">Code: <b>{member.referral_code}</b>. Share this link. Registrations through it count for you.</p>
      </section>
      <section className="grid grid-cols-3 gap-3 text-center">
        {(
          [
            ["Registered", mine.total],
            ["Paid", mine.paid],
            ["Allocated", mine.allocated],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="card">
            <div className="text-2xl font-bold">{v}</div>
            <div className="text-xs text-slate-500">{label}</div>
          </div>
        ))}
      </section>
      <p className="text-center text-xs text-slate-500">This page is private to you. Do not share it.</p>
    </main>
  );
}
