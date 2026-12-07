import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { getDelegateAllocation } from "@/lib/server/email";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { cancelByToken } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

const STEPS = ["registered", "paid", "allocated"] as const;

export default async function StatusPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{16,64}$/.test(token)) notFound();
  const { data: reg } = await db()
    .from("registrations")
    .select("id, name, status, amount_due, created_at, transaction_id")
    .eq("status_token", token)
    .maybeSingle();
  if (!reg) notFound();
  const s = await getSettings();
  const alloc = await getDelegateAllocation(reg.id);
  const visible = alloc && alloc.released ? alloc : null;
  const C = s.label_committee;
  const P = s.label_portfolio;

  const message: Record<string, string> = {
    registered: `We have your registration. Our team is verifying your payment of Rs ${reg.amount_due}.`,
    paid: `Your payment is verified and your seat is confirmed. Your ${C.toLowerCase()} and ${P.toLowerCase()} will be emailed when allocations are released.`,
    allocated: visible ? `Your allocation is ready.` : `Your payment is verified. Your ${C.toLowerCase()} and ${P.toLowerCase()} will be emailed when allocations are released.`,
    waitlisted: "You are on the waitlist. We will email you if a seat opens up.",
    cancelled: "This registration is cancelled.",
  };
  const stepIndex = reg.status === "allocated" && !visible ? 1 : STEPS.indexOf(reg.status as (typeof STEPS)[number]);

  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-8">
      <header className="text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{s.event_name}</p>
        <h1>Hi {reg.name}</h1>
      </header>

      <section className="card space-y-4">
        {stepIndex >= 0 && (
          <ol className="flex justify-between text-xs">
            {["Registered", "Payment verified", "Allocated"].map((label, i) => (
              <li key={label} className={`flex-1 text-center ${i <= stepIndex ? "font-semibold text-brand-700" : "text-slate-400"}`}>
                <div className={`mx-auto mb-1 h-2 rounded-full ${i <= stepIndex ? "bg-brand-500" : "bg-slate-200"}`} />
                {label}
              </li>
            ))}
          </ol>
        )}
        <p className="text-sm">{message[reg.status]}</p>
      </section>

      {visible && reg.status !== "cancelled" && (
        <section className="card space-y-2">
          <h2>Your allocation</h2>
          <p>
            <span className="text-xs uppercase text-slate-500">{C}</span>
            <br />
            <b>{visible.committee_name}</b>
          </p>
          <p>
            <span className="text-xs uppercase text-slate-500">{P}</span>
            <br />
            <b>{visible.portfolio_name}</b>
          </p>
          {visible.agenda && <p className="text-sm">Agenda: {visible.agenda}</p>}
          {visible.study_guide_url && (
            <a className="btn-primary no-underline" href={visible.study_guide_url} target="_blank" rel="noreferrer">
              Open study guide
            </a>
          )}
        </section>
      )}

      {reg.status !== "cancelled" && (
        <details className="card">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Cancel my registration</summary>
          <ActionForm action={cancelByToken} className="mt-3 space-y-3" confirm="Cancel your registration? This frees your seat and cannot be undone by you.">
            <input type="hidden" name="token" value={token} />
            {s.refund_policy && <p className="text-xs text-slate-600"><b>Refund policy:</b> {s.refund_policy}</p>}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="confirm" required className="mt-1" /> I want to cancel and give up my seat.
            </label>
            <SubmitButton className="btn-danger">Cancel registration</SubmitButton>
          </ActionForm>
        </details>
      )}

      <p className="text-center text-xs text-slate-500">
        Keep this page private.{s.contact_email ? <> Questions: <a href={`mailto:${s.contact_email}`}>{s.contact_email}</a></> : null}
      </p>
    </main>
  );
}
