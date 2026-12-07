import Link from "next/link";
import { db } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { loadCommittees, loadPortfolios, loadWaves } from "@/lib/server/data";
import { allocationGate } from "@/lib/server/gate";
import { waitlistSuggestion } from "@/lib/server/lifecycle";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { promoteAction } from "./registrations/actions";
import { STATUS_STYLE } from "@/lib/types";

export const dynamic = "force-dynamic";

function Bar({ value, max, tone = "bg-brand-500" }: { value: number; max: number; tone?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ test?: string }> }) {
  const sp = await searchParams;
  const includeTest = sp.test === "1";
  const [s, committees, portfolios, waves, suggestion, regsRes, allocRes] = await Promise.all([
    getSettings(),
    loadCommittees(true),
    loadPortfolios(true),
    loadWaves(),
    waitlistSuggestion(),
    db().from("registrations").select("id, status, first_timer, is_test, is_somaiya, preferences(rank, committee_id)"),
    db().from("allocations").select("registration_id, portfolio_id, allocation_runs!inner(status)").eq("allocation_runs.status", "finalized"),
  ]);
  type R = { id: string; status: string; first_timer: boolean; is_test: boolean; is_somaiya: boolean; preferences: { rank: number; committee_id: string }[] };
  const regs = ((regsRes.data ?? []) as R[]).filter((r) => includeTest || !r.is_test);
  const regIds = new Set(regs.map((r) => r.id));
  const regById = new Map(regs.map((r) => [r.id, r]));

  const counts: Record<string, number> = { registered: 0, paid: 0, allocated: 0, waitlisted: 0, cancelled: 0 };
  for (const r of regs) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const holding = counts.registered + counts.paid + counts.allocated;

  const portById = new Map(portfolios.map((p) => [p.id, p]));
  const allocatedBy = new Map<string, { total: number; ft: number }>();
  for (const a of (allocRes.data ?? []) as unknown as { registration_id: string; portfolio_id: string | null }[]) {
    if (!a.portfolio_id || !regIds.has(a.registration_id)) continue;
    const cid = portById.get(a.portfolio_id)?.committee_id;
    if (!cid) continue;
    const v = allocatedBy.get(cid) ?? { total: 0, ft: 0 };
    v.total++;
    if (regById.get(a.registration_id)?.first_timer) v.ft++;
    allocatedBy.set(cid, v);
  }
  const demand = new Map<string, { paid: number; ft: number; any: number }>();
  for (const r of regs) {
    if (r.status !== "paid" && r.status !== "allocated") continue;
    const first = r.preferences.find((p) => p.rank === 1)?.committee_id;
    if (!first) continue;
    const v = demand.get(first) ?? { paid: 0, ft: 0, any: 0 };
    v.paid++;
    if (r.first_timer) v.ft++;
    demand.set(first, v);
  }

  const gateWave = waves.find((w) => w.status === "open") ?? [...waves].reverse().find((w) => w.status === "closed") ?? null;
  const gate = gateWave ? await allocationGate(gateWave.id) : null;
  const C = s.label_committee;

  const totalPaidLike = counts.paid + counts.allocated;
  const ftPaid = regs.filter((r) => (r.status === "paid" || r.status === "allocated") && r.first_timer).length;

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>Dashboard</h1>
        <Link href={includeTest ? "/admin" : "/admin?test=1"} className="text-sm">
          {includeTest ? "Hide test rows" : "Include test rows"}
        </Link>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="card">
          <div className="text-xs uppercase text-slate-500">Holding a place</div>
          <div className="text-2xl font-bold">{holding}<span className="text-sm font-normal text-slate-500"> / {s.registration_cap}</span></div>
          <Bar value={holding} max={s.registration_cap} />
        </div>
        {Object.entries(counts).map(([k, v]) => (
          <Link key={k} href={`/admin/registrations?status=${k}${includeTest ? "&test=1" : ""}`} className="card no-underline">
            <div className="text-xs uppercase text-slate-500">{k}</div>
            <div className="text-2xl font-bold text-slate-900">{v}</div>
            <span className={`badge ${STATUS_STYLE[k]}`}>{k}</span>
          </Link>
        ))}
      </section>

      {suggestion.next && suggestion.freePlaces > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <span>
            A place is free. Next on the waitlist: <b>{suggestion.next.name}</b> ({suggestion.waiting} waiting).
          </span>
          <ActionForm action={promoteAction}>
            <input type="hidden" name="id" value={suggestion.next.id} />
            <SubmitButton className="btn-primary btn-sm">Promote from waitlist</SubmitButton>
          </ActionForm>
        </div>
      )}

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Allocation gate {gateWave && <span className="text-sm font-normal text-slate-500">({gateWave.name})</span>}</h2>
          {gate && (
            <span className={`badge ${gate.ok ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>
              {gate.ok ? "Thresholds met" : "Locked"}
            </span>
          )}
        </div>
        {!gate ? (
          <p className="text-sm text-slate-600">No open or closed wave yet.</p>
        ) : (
          <>
            <div>
              <div className="flex justify-between text-sm">
                <span>Total paid in wave</span>
                <span>{gate.totalPaid} / {gate.minTotal}</span>
              </div>
              <Bar value={gate.totalPaid} max={gate.minTotal} tone={gate.totalPaid >= gate.minTotal ? "bg-green-500" : "bg-amber-500"} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {gate.perCommittee.map((c) => (
                <div key={c.id}>
                  <div className="flex justify-between text-sm">
                    <span>{c.name} (first choice)</span>
                    <span>{c.count} / {gate.minPerCommittee}</span>
                  </div>
                  <Bar value={c.count} max={gate.minPerCommittee} tone={c.ok ? "bg-green-500" : "bg-amber-500"} />
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="card space-y-4">
        <h2>{C} fill</h2>
        <p className="text-xs text-slate-500">Allocated (finalized runs) against the {C.toLowerCase()} cap, with paid first-choice demand.</p>
        <div className="space-y-3">
          {committees.map((c) => {
            const a = allocatedBy.get(c.id) ?? { total: 0, ft: 0 };
            const d = demand.get(c.id) ?? { paid: 0, ft: 0, any: 0 };
            const seats = portfolios.filter((p) => p.committee_id === c.id).reduce((x, p) => x + p.seats, 0);
            return (
              <div key={c.id}>
                <div className="flex flex-wrap justify-between gap-2 text-sm">
                  <span className="font-medium">{c.name}</span>
                  <span className="text-slate-600">
                    {a.total} allocated / cap {c.delegate_cap} · {seats} seats · {d.paid} paid first choice
                  </span>
                </div>
                <Bar value={a.total} max={c.delegate_cap} />
              </div>
            );
          })}
          {committees.length === 0 && <p className="text-sm text-slate-600">No {C.toLowerCase()}s yet.</p>}
        </div>
      </section>

      <section className="card space-y-3">
        <h2>Experience mix</h2>
        <p className="text-xs text-slate-500">Information only. Not enforced by allocation.</p>
        <p className="text-sm">
          Paid delegates: {totalPaidLike}. First-timers: {ftPaid} ({totalPaidLike ? Math.round((ftPaid / totalPaidLike) * 100) : 0}%).
        </p>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>{C}</th>
                <th>Paid first choice</th>
                <th>First-timers</th>
                <th>Allocated</th>
                <th>Allocated first-timers</th>
              </tr>
            </thead>
            <tbody>
              {committees.map((c) => {
                const a = allocatedBy.get(c.id) ?? { total: 0, ft: 0 };
                const d = demand.get(c.id) ?? { paid: 0, ft: 0, any: 0 };
                return (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{d.paid}</td>
                    <td>{d.ft} {d.paid ? `(${Math.round((d.ft / d.paid) * 100)}%)` : ""}</td>
                    <td>{a.total}</td>
                    <td>{a.ft} {a.total ? `(${Math.round((a.ft / a.total) * 100)}%)` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
