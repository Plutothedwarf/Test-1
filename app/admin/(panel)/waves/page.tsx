import { loadCommittees, loadPortfolios, loadWaves, allWavePortfolios, takenSeats } from "@/lib/server/data";
import { getSettings } from "@/lib/server/settings";
import { db } from "@/lib/server/supabase";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { fmtDate, toLocalInput } from "@/lib/format";
import { TIER_LABEL, type Wave } from "@/lib/types";
import { saveWave, setWaveStatus, deleteWave, saveWavePortfolios, releaseByPercent } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-slate-200 text-slate-700",
  open: "bg-green-100 text-green-800",
  closed: "bg-amber-100 text-amber-800",
  allocated: "bg-blue-100 text-blue-800",
};

function WaveFields({ w }: { w?: Wave }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {w && <input type="hidden" name="id" value={w.id} />}
      <div>
        <label className="label">Name</label>
        <input name="name" className="input" defaultValue={w?.name} required placeholder="Wave 1" />
      </div>
      <div>
        <label className="label">Opens at (IST, optional)</label>
        <input name="opens_at" type="datetime-local" className="input" defaultValue={toLocalInput(w?.opens_at)} />
      </div>
      <div>
        <label className="label">Closes at (IST, optional)</label>
        <input name="closes_at" type="datetime-local" className="input" defaultValue={toLocalInput(w?.closes_at)} />
      </div>
    </div>
  );
}

export default async function WavesPage() {
  const [s, waves, committees, portfolios, wp, taken, regs] = await Promise.all([
    getSettings(),
    loadWaves(),
    loadCommittees(),
    loadPortfolios(),
    allWavePortfolios(),
    takenSeats(),
    db().from("registrations").select("wave_id, status").eq("is_test", false),
  ]);
  const regCount = new Map<string, { total: number; paid: number }>();
  for (const r of regs.data ?? []) {
    if (!r.wave_id) continue;
    const c = regCount.get(r.wave_id) ?? { total: 0, paid: 0 };
    c.total++;
    if (r.status === "paid" || r.status === "allocated") c.paid++;
    regCount.set(r.wave_id, c);
  }
  const P = s.label_portfolio;

  return (
    <div className="max-w-5xl space-y-6">
      <h1>Waves</h1>
      <p className="text-sm text-slate-600">
        A wave releases a chosen set of {P.toLowerCase()}s. Only one wave can be open at a time. Registrations join the open wave.
      </p>

      <details className="card">
        <summary className="cursor-pointer font-semibold">Create a wave</summary>
        <ActionForm action={saveWave} className="mt-4 space-y-3" resetOnSuccess>
          <WaveFields />
          <SubmitButton>Create wave</SubmitButton>
        </ActionForm>
      </details>

      {waves.length === 0 && <p className="text-slate-600">No waves yet.</p>}

      {waves.map((w) => {
        const released = new Set(wp.filter((r) => r.wave_id === w.id).map((r) => r.portfolio_id));
        const relPorts = portfolios.filter((p) => released.has(p.id));
        const seatsBy = (t: string) => relPorts.filter((p) => p.tier === t).reduce((a, p) => a + p.seats, 0);
        const counts = regCount.get(w.id) ?? { total: 0, paid: 0 };
        return (
          <section key={w.id} className="card space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2>
                  {w.name} <span className={`badge ${STATUS_STYLE[w.status]}`}>{w.status}</span>
                </h2>
                <p className="text-sm text-slate-600">
                  {w.opens_at ? `Opens ${fmtDate(w.opens_at)}. ` : ""}
                  {w.closes_at ? `Closes ${fmtDate(w.closes_at)}. ` : ""}
                  {counts.total} registrations, {counts.paid} paid. Released: {relPorts.length} {P.toLowerCase()}s ({seatsBy("key")} Key, {seatsBy("standard")} Standard, {seatsBy("general")} General seats).
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(["draft", "open", "closed", "allocated"] as const)
                  .filter((st) => st !== w.status)
                  .map((st) => (
                    <ActionForm key={st} action={setWaveStatus} confirm={st === "open" ? "Open this wave? Any other open wave will be closed." : undefined}>
                      <input type="hidden" name="id" value={w.id} />
                      <input type="hidden" name="status" value={st} />
                      <SubmitButton className={st === "open" ? "btn-primary btn-sm" : "btn-secondary btn-sm"}>
                        {st === "open" ? "Open" : st === "closed" ? "Close" : st === "draft" ? "Back to draft" : "Mark allocated"}
                      </SubmitButton>
                    </ActionForm>
                  ))}
                <ActionForm action={deleteWave} confirm={`Delete ${w.name}?`}>
                  <input type="hidden" name="id" value={w.id} />
                  <SubmitButton className="btn-danger btn-sm">Delete</SubmitButton>
                </ActionForm>
              </div>
            </div>

            <details>
              <summary className="cursor-pointer text-sm font-medium text-brand-600">Edit wave</summary>
              <ActionForm action={saveWave} className="mt-3 space-y-3">
                <WaveFields w={w} />
                <SubmitButton>Save</SubmitButton>
              </ActionForm>
            </details>

            <div className="rounded-lg bg-slate-50 p-3">
              <h3 className="mb-2 text-sm font-semibold">Release helper: percentage of seats per tier</h3>
              <ActionForm action={releaseByPercent} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="wave_id" value={w.id} />
                {(["key", "standard", "general"] as const).map((t) => (
                  <div key={t}>
                    <label className="label">{TIER_LABEL[t]} %</label>
                    <input name={`pct_${t}`} type="number" min={0} max={100} className="input w-24" defaultValue={t === "general" ? 100 : t === "standard" ? 60 : 40} />
                  </div>
                ))}
                <SubmitButton className="btn-secondary">Release</SubmitButton>
              </ActionForm>
              <p className="help">
                Adds {P.toLowerCase()}s in each committee until the share of seats in that tier is reached. Keeps the rest in reserve for later waves. Never removes.
              </p>
            </div>

            <details>
              <summary className="cursor-pointer text-sm font-medium text-brand-600">Choose released {P.toLowerCase()}s by hand</summary>
              <ActionForm action={saveWavePortfolios} className="mt-3 space-y-4">
                <input type="hidden" name="wave_id" value={w.id} />
                {committees.map((c) => {
                  const ps = portfolios.filter((p) => p.committee_id === c.id && p.active);
                  if (!ps.length) return null;
                  return (
                    <fieldset key={c.id}>
                      <legend className="mb-1 text-sm font-semibold">{c.name}</legend>
                      <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                        {ps.map((p) => {
                          const t = taken.get(p.id) ?? 0;
                          return (
                            <label key={p.id} className="flex items-center gap-2 text-sm">
                              <input type="checkbox" name="portfolio_id" value={p.id} defaultChecked={released.has(p.id)} />
                              <span>
                                {p.name} <span className="text-xs text-slate-500">({TIER_LABEL[p.tier]}, {p.seats} seat{p.seats > 1 ? "s" : ""}{t ? `, ${t} taken` : ""})</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  );
                })}
                <SubmitButton>Save released {P.toLowerCase()}s</SubmitButton>
              </ActionForm>
            </details>
          </section>
        );
      })}
    </div>
  );
}
