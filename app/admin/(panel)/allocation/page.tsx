import Link from "next/link";
import { db } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { loadCommittees, loadPortfolios, loadWaves } from "@/lib/server/data";
import { allocationGate } from "@/lib/server/gate";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import ReleasePanel from "@/components/admin/ReleasePanel";
import { fmtDate } from "@/lib/format";
import { FLAG_LABEL, TIER_LABEL } from "@/lib/types";
import type { CommitteeStat } from "@/lib/allocation";
import { runAllocation, rerunAroundLocks, toggleLock, lockAll, swapDelegates, moveDelegate, finalizeRun, discardDraft } from "./actions";

export const dynamic = "force-dynamic";

type SP = { wave?: string; run?: string; flagged?: string; committee?: string };

type AllocRow = {
  id: string;
  registration_id: string;
  portfolio_id: string | null;
  locked: boolean;
  reason: string;
  flags: string[];
  released: boolean;
  needs_resend: boolean;
  rank: number | null;
  score: number;
  registrations: {
    name: string;
    email: string;
    college: string;
    first_timer: boolean;
    status: string;
    is_test: boolean;
    preferences: { rank: number; committee_id: string; portfolio_id: string | null }[];
  };
};

export default async function AllocationPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const [s, waves, committees, portfolios] = await Promise.all([getSettings(), loadWaves(), loadCommittees(), loadPortfolios()]);
  const C = s.label_committee;
  const P = s.label_portfolio;

  const wave =
    waves.find((w) => w.id === sp.wave) ??
    waves.find((w) => w.status === "closed") ??
    waves.find((w) => w.status === "open") ??
    waves[waves.length - 1];

  if (!wave) {
    return (
      <div className="space-y-4">
        <h1>Allocation</h1>
        <p className="text-slate-600">Create a wave first.</p>
      </div>
    );
  }

  const [gate, runsRes] = await Promise.all([
    allocationGate(wave.id),
    db().from("allocation_runs").select("*").eq("wave_id", wave.id).order("created_at", { ascending: false }),
  ]);
  const runs = (runsRes.data ?? []) as { id: string; seed: string; status: string; created_at: string; created_by: string; summary: Record<string, unknown> }[];
  const run = runs.find((r) => r.id === sp.run) ?? runs.find((r) => r.status === "draft") ?? runs[0];

  let rows: AllocRow[] = [];
  if (run) {
    const res = await db()
      .from("allocations")
      .select("id, registration_id, portfolio_id, locked, reason, flags, released, needs_resend, rank, score, registrations(name, email, college, first_timer, status, is_test, preferences(rank, committee_id, portfolio_id))")
      .eq("run_id", run.id);
    rows = (res.data ?? []) as unknown as AllocRow[];
  }
  const portById = new Map(portfolios.map((p) => [p.id, p]));
  const comById = new Map(committees.map((c) => [c.id, c]));
  const comOf = (pid: string | null) => (pid ? comById.get(portById.get(pid)?.committee_id ?? "") : undefined);

  rows.sort((a, b) => {
    const ca = comOf(a.portfolio_id)?.sort_order ?? 9999;
    const cb = comOf(b.portfolio_id)?.sort_order ?? 9999;
    return ca - cb || (comOf(a.portfolio_id)?.name ?? "~").localeCompare(comOf(b.portfolio_id)?.name ?? "~") || a.registrations.name.localeCompare(b.registrations.name);
  });
  let shown = rows;
  if (sp.flagged === "1") shown = shown.filter((r) => r.flags.length > 0);
  if (sp.committee) shown = shown.filter((r) => (sp.committee === "none" ? !r.portfolio_id : comOf(r.portfolio_id)?.id === sp.committee));

  const stats = ((run?.summary?.committeeStats as CommitteeStat[]) ?? []).map((st) => ({ ...st, name: comById.get(st.committeeId)?.name ?? "?" }));
  const placed = rows.filter((r) => r.portfolio_id).length;
  const unplaced = rows.length - placed;
  const rankCount = [1, 2, 3, 4].map((k) => rows.filter((r) => r.portfolio_id && r.rank === k).length);
  const offList = rows.filter((r) => r.portfolio_id && r.rank === null).length;
  const isDraft = run?.status === "draft";
  const qs = (patch: Partial<SP>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ wave: wave.id, run: run?.id, flagged: sp.flagged, committee: sp.committee, ...patch })) if (v) u.set(k, v);
    return `?${u.toString()}`;
  };
  const delegateOptions = [...rows].sort((a, b) => a.registrations.name.localeCompare(b.registrations.name));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>Allocation</h1>
        <form method="get" className="flex items-center gap-2">
          <select name="wave" defaultValue={wave.id} className="input">
            {waves.map((w) => (
              <option key={w.id} value={w.id}>{w.name} ({w.status})</option>
            ))}
          </select>
          <button className="btn-secondary btn-sm">Go</button>
        </form>
      </div>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Run allocation for {wave.name}</h2>
          <span className={`badge ${gate.ok ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>
            {gate.ok ? "Thresholds met" : "Thresholds not met"}
          </span>
        </div>
        <p className="text-sm text-slate-600">
          Paid in wave: {gate.totalPaid} / {gate.minTotal}.{" "}
          {gate.perCommittee.map((c) => `${c.name} ${c.count}/${gate.minPerCommittee}`).join(", ")}.
        </p>
        <ActionForm action={runAllocation} className="flex flex-wrap items-end gap-3" confirm="Run allocation now? This replaces any existing draft for this wave.">
          <input type="hidden" name="wave_id" value={wave.id} />
          <div>
            <label className="label">Seed (blank for random)</label>
            <input name="seed" className="input w-44 font-mono" placeholder="random" maxLength={64} />
          </div>
          {!gate.ok && (
            <label className="flex items-center gap-2 pb-2 text-sm text-amber-800">
              <input type="checkbox" name="override" /> Override thresholds (I confirm)
            </label>
          )}
          <SubmitButton pendingText="Running...">Run Allocation</SubmitButton>
        </ActionForm>
        <p className="help">Uses paid registrations of this wave plus unplaced paid ones from earlier waves. Same seed and same data give the same result.</p>
      </section>

      {runs.length > 0 && (
        <nav className="flex flex-wrap gap-2 text-sm">
          {runs.map((r) => (
            <Link key={r.id} href={qs({ run: r.id })} className={`btn btn-sm no-underline ${r.id === run?.id ? "bg-brand-600 text-white" : "btn-secondary"}`}>
              {r.status === "draft" ? "Draft" : "Finalized"} · seed {r.seed} · {fmtDate(r.created_at)}
            </Link>
          ))}
        </nav>
      )}

      {run && (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ["Placed", placed],
              ["Unplaced", unplaced],
              ["Pref 1", rankCount[0]],
              ["Pref 2", rankCount[1]],
              ["Pref 3", rankCount[2]],
              ["Pref 4", rankCount[3]],
              ["Off list", offList],
            ].map(([k, v]) => (
              <div key={k as string} className="card">
                <div className="text-xs uppercase text-slate-500">{k}</div>
                <div className="text-xl font-bold">{v}</div>
              </div>
            ))}
          </section>

          <section className="card space-y-3">
            <h2>{C} balance and experience mix</h2>
            <p className="help">Information only. Average fill {String(run.summary?.averageFill ?? "")}, solver iterations {String(run.summary?.iterations ?? "")}.</p>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{C}</th>
                    <th>Filled</th>
                    <th>Cap left</th>
                    <th>First-timers</th>
                    <th>Experienced</th>
                    <th>Avg score</th>
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.map((st) => (
                    <tr key={st.committeeId}>
                      <td>
                        <Link href={qs({ committee: st.committeeId })}>{st.name}</Link>
                      </td>
                      <td>{st.filled}</td>
                      <td>{st.cap}</td>
                      <td>{st.firstTimers}</td>
                      <td>{st.experienced}</td>
                      <td>{st.avgScore}</td>
                      <td>{st.flags.map((f) => FLAG_LABEL[f] ?? f).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="help">Stats reflect the solver output. Manual swaps and moves update the table below, not this summary.</p>
          </section>

          <section className="card space-y-4">
            <h2>{isDraft ? "Adjust the draft" : "Corrections"}</h2>
            {!isDraft && <p className="text-sm text-amber-800">This run is finalized. Changes to released rows are marked for a corrected email.</p>}
            <div className="grid gap-4 lg:grid-cols-2">
              <ActionForm action={swapDelegates} className="space-y-2">
                <input type="hidden" name="run_id" value={run.id} />
                <label className="label">Swap two delegates</label>
                <select name="a" className="input" required defaultValue="">
                  <option value="" disabled>First delegate</option>
                  {delegateOptions.map((r) => (
                    <option key={r.registration_id} value={r.registration_id}>{r.registrations.name}: {portById.get(r.portfolio_id ?? "")?.name ?? "unplaced"}</option>
                  ))}
                </select>
                <select name="b" className="input" required defaultValue="">
                  <option value="" disabled>Second delegate</option>
                  {delegateOptions.map((r) => (
                    <option key={r.registration_id} value={r.registration_id}>{r.registrations.name}: {portById.get(r.portfolio_id ?? "")?.name ?? "unplaced"}</option>
                  ))}
                </select>
                <SubmitButton className="btn-secondary">Swap</SubmitButton>
              </ActionForm>
              <ActionForm action={moveDelegate} className="space-y-2">
                <input type="hidden" name="run_id" value={run.id} />
                <label className="label">Move a delegate</label>
                <select name="registration_id" className="input" required defaultValue="">
                  <option value="" disabled>Delegate</option>
                  {delegateOptions.map((r) => (
                    <option key={r.registration_id} value={r.registration_id}>{r.registrations.name}: {portById.get(r.portfolio_id ?? "")?.name ?? "unplaced"}</option>
                  ))}
                </select>
                <select name="portfolio_id" className="input" defaultValue="">
                  <option value="">Unplaced</option>
                  {committees.map((c) => (
                    <optgroup key={c.id} label={c.name}>
                      {portfolios
                        .filter((p) => p.committee_id === c.id && p.active)
                        .map((p) => (
                          <option key={p.id} value={p.id}>{p.name} ({TIER_LABEL[p.tier]})</option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" name="force" /> Allow over capacity
                </label>
                <SubmitButton className="btn-secondary">Move</SubmitButton>
              </ActionForm>
            </div>

            {isDraft && (
              <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
                <ActionForm action={lockAll}>
                  <input type="hidden" name="run_id" value={run.id} />
                  <input type="hidden" name="value" value="true" />
                  <SubmitButton className="btn-secondary btn-sm">Lock all placed</SubmitButton>
                </ActionForm>
                <ActionForm action={lockAll}>
                  <input type="hidden" name="run_id" value={run.id} />
                  <input type="hidden" name="value" value="false" />
                  <SubmitButton className="btn-secondary btn-sm">Unlock all</SubmitButton>
                </ActionForm>
                <ActionForm action={rerunAroundLocks} className="flex items-end gap-2">
                  <input type="hidden" name="run_id" value={run.id} />
                  <div>
                    <label className="label">Re-run seed</label>
                    <input name="seed" className="input w-36 font-mono" placeholder={run.seed} />
                  </div>
                  <SubmitButton className="btn-secondary">Re-run around locks</SubmitButton>
                </ActionForm>
                <ActionForm action={finalizeRun} className="flex items-end gap-2" confirm="Finalize this run? Placed delegates become allocated. Nothing is sent to delegates until you release.">
                  <input type="hidden" name="run_id" value={run.id} />
                  <label className="flex items-center gap-1 pb-2 text-xs">
                    <input type="checkbox" name="force" /> Finalize anyway
                  </label>
                  <SubmitButton>Finalize</SubmitButton>
                </ActionForm>
                <ActionForm action={discardDraft} confirm="Discard this draft?">
                  <input type="hidden" name="run_id" value={run.id} />
                  <SubmitButton className="btn-danger btn-sm">Discard draft</SubmitButton>
                </ActionForm>
              </div>
            )}
          </section>

          {!isDraft && (
            <ReleasePanel
              runId={run.id}
              placed={placed}
              released={rows.filter((r) => r.portfolio_id && r.released).length}
              needsResend={rows.filter((r) => r.portfolio_id && r.released && r.needs_resend).length}
            />
          )}

          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>Results ({shown.length})</h2>
              <div className="flex flex-wrap gap-2 text-sm">
                <Link href={qs({ flagged: sp.flagged === "1" ? undefined : "1" })}>{sp.flagged === "1" ? "Show all" : "Flagged only"}</Link>
                <Link href={qs({ committee: "none" })}>Unplaced</Link>
                {sp.committee && <Link href={qs({ committee: undefined })}>All {C.toLowerCase()}s</Link>}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Delegate</th>
                    <th>{C}</th>
                    <th>{P}</th>
                    <th>Rank</th>
                    <th>Score</th>
                    <th>Reason</th>
                    <th>Flags</th>
                    <th>Lock</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const p = r.portfolio_id ? portById.get(r.portfolio_id) : undefined;
                    return (
                      <tr key={r.id} className={r.portfolio_id ? "" : "bg-red-50"}>
                        <td>
                          <div className="font-medium">
                            {r.registrations.name} {r.registrations.is_test && <span className="badge bg-purple-100 text-purple-800">test</span>}
                          </div>
                          <div className="text-xs text-slate-500">
                            {r.registrations.college}
                            {r.registrations.first_timer ? " · first-timer" : ""}
                          </div>
                          <div className="text-xs text-slate-400">
                            {[...r.registrations.preferences]
                              .sort((a, b) => a.rank - b.rank)
                              .map((pp) => `${pp.rank}. ${comById.get(pp.committee_id)?.name ?? "?"}${pp.portfolio_id ? `: ${portById.get(pp.portfolio_id)?.name ?? "?"}` : ""}`)
                              .join(" | ")}
                          </div>
                        </td>
                        <td>{comOf(r.portfolio_id)?.name ?? "None"}</td>
                        <td>
                          {p ? (
                            <>
                              {p.name} <span className="text-xs text-slate-500">({TIER_LABEL[p.tier]}{p.reserved_for_first_timers ? ", reserved" : ""})</span>
                            </>
                          ) : (
                            "Unplaced"
                          )}
                          {r.released && <div className="text-xs text-green-700">released{r.needs_resend ? ", needs resend" : ""}</div>}
                        </td>
                        <td>{r.rank ?? (r.portfolio_id ? "off" : "")}</td>
                        <td>{Number(r.score)}</td>
                        <td className="max-w-xs text-xs">{r.reason}</td>
                        <td className="text-xs">
                          {r.flags.map((f) => (
                            <span key={f} className="mb-1 mr-1 inline-block rounded bg-amber-100 px-1 text-amber-900">{FLAG_LABEL[f] ?? f}</span>
                          ))}
                        </td>
                        <td>
                          {isDraft ? (
                            <ActionForm action={toggleLock} inlineMessage={false}>
                              <input type="hidden" name="allocation_id" value={r.id} />
                              <SubmitButton className={r.locked ? "btn-primary btn-sm" : "btn-secondary btn-sm"} pendingText="...">
                                {r.locked ? "Locked" : "Lock"}
                              </SubmitButton>
                            </ActionForm>
                          ) : (
                            <span className="text-xs text-slate-500">final</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
