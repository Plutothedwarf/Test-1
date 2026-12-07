import { loadCommittees, loadPortfolios } from "@/lib/server/data";
import { getSettings } from "@/lib/server/settings";
import { db } from "@/lib/server/supabase";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { TIER_LABEL, type Committee, type Portfolio } from "@/lib/types";
import { saveCommittee, deleteCommittee, savePortfolio, deletePortfolio, applyReservedShare } from "./actions";

export const dynamic = "force-dynamic";

function CommitteeFields({ c }: { c?: Committee }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {c && <input type="hidden" name="id" value={c.id} />}
      <div>
        <label className="label">Name</label>
        <input name="name" className="input" defaultValue={c?.name} required />
      </div>
      <div>
        <label className="label">Study guide link (Drive)</label>
        <input name="study_guide_url" className="input" defaultValue={c?.study_guide_url} placeholder="https://drive.google.com/..." />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Agenda</label>
        <textarea name="agenda" className="input" rows={2} defaultValue={c?.agenda} />
      </div>
      <div>
        <label className="label">Delegate cap</label>
        <input name="delegate_cap" type="number" min={0} className="input" defaultValue={c?.delegate_cap ?? 50} />
      </div>
      <div>
        <label className="label">Sort order</label>
        <input name="sort_order" type="number" min={0} className="input" defaultValue={c?.sort_order ?? 0} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={c ? c.active : true} /> Active
      </label>
    </div>
  );
}

function PortfolioFields({ p, committeeId }: { p?: Portfolio; committeeId: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-6">
      {p && <input type="hidden" name="id" value={p.id} />}
      <input type="hidden" name="committee_id" value={committeeId} />
      <div className="sm:col-span-2">
        <label className="label">Name</label>
        <input name="name" className="input" defaultValue={p?.name} required />
      </div>
      <div>
        <label className="label">Tier</label>
        <select name="tier" className="input" defaultValue={p?.tier ?? "general"}>
          <option value="key">Key</option>
          <option value="standard">Standard</option>
          <option value="general">General</option>
        </select>
      </div>
      <div>
        <label className="label">Seats</label>
        <input name="seats" type="number" min={1} className="input" defaultValue={p?.seats ?? 1} />
      </div>
      <div>
        <label className="label">Sort</label>
        <input name="sort_order" type="number" min={0} className="input" defaultValue={p?.sort_order ?? 0} />
      </div>
      <div className="flex flex-col justify-end gap-1 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="reserved_for_first_timers" defaultChecked={p?.reserved_for_first_timers} /> First-timer reserved
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="active" defaultChecked={p ? p.active : true} /> Active
        </label>
      </div>
      <div className="sm:col-span-6">
        <label className="label">Description</label>
        <input name="description" className="input" defaultValue={p?.description} />
      </div>
    </div>
  );
}

export default async function CommitteesPage() {
  const [s, committees, portfolios, prefsRes, allocRes] = await Promise.all([
    getSettings(),
    loadCommittees(),
    loadPortfolios(),
    db().from("preferences").select("portfolio_id, committee_id"),
    db().from("allocations").select("portfolio_id"),
  ]);
  const prefCount = new Map<string, number>();
  const committeePrefCount = new Map<string, number>();
  for (const r of prefsRes.data ?? []) {
    if (r.portfolio_id) prefCount.set(r.portfolio_id, (prefCount.get(r.portfolio_id) ?? 0) + 1);
    committeePrefCount.set(r.committee_id, (committeePrefCount.get(r.committee_id) ?? 0) + 1);
  }
  const allocCount = new Map<string, number>();
  for (const r of allocRes.data ?? []) if (r.portfolio_id) allocCount.set(r.portfolio_id, (allocCount.get(r.portfolio_id) ?? 0) + 1);

  const C = s.label_committee;
  const P = s.label_portfolio;

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{C}s and {P}s</h1>
        <ActionForm action={applyReservedShare} confirm={`Mark about ${s.reserved_first_timer_share}% of Standard seats in every ${C.toLowerCase()} as first-timer reserved? This overwrites the current reserved flags on Standard ${P.toLowerCase()}s.`}>
          <SubmitButton className="btn-secondary">Apply first-timer share ({s.reserved_first_timer_share}%)</SubmitButton>
        </ActionForm>
      </div>

      <details className="card">
        <summary className="cursor-pointer font-semibold">Add a {C.toLowerCase()}</summary>
        <ActionForm action={saveCommittee} className="mt-4 space-y-3" resetOnSuccess>
          <CommitteeFields />
          <SubmitButton>Add {C.toLowerCase()}</SubmitButton>
        </ActionForm>
      </details>

      {committees.length === 0 && <p className="text-slate-600">No {C.toLowerCase()}s yet.</p>}

      {committees.map((c) => {
        const ps = portfolios.filter((p) => p.committee_id === c.id);
        const seats = ps.filter((p) => p.active).reduce((a, p) => a + p.seats, 0);
        const byTier = (t: string) => ps.filter((p) => p.active && p.tier === t).reduce((a, p) => a + p.seats, 0);
        return (
          <section key={c.id} className={`card space-y-4 ${c.active ? "" : "opacity-70"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2>
                  {c.name} {!c.active && <span className="badge bg-slate-200 text-slate-700">Inactive</span>}
                </h2>
                <p className="text-sm text-slate-600">
                  {seats} seats ({byTier("key")} Key, {byTier("standard")} Standard, {byTier("general")} General), cap {c.delegate_cap}
                  {seats > c.delegate_cap && <span className="text-amber-700"> (more seats than the cap)</span>}
                </p>
                {c.agenda && <p className="mt-1 text-sm">Agenda: {c.agenda}</p>}
                {c.study_guide_url && (
                  <a className="text-sm" href={c.study_guide_url} target="_blank" rel="noreferrer">Study guide</a>
                )}
              </div>
              <ActionForm
                action={deleteCommittee}
                confirm={`Delete ${c.name} and all its ${P.toLowerCase()}s? ${committeePrefCount.get(c.id) ?? 0} preference(s) reference it.`}
              >
                <input type="hidden" name="id" value={c.id} />
                <SubmitButton className="btn-danger btn-sm">Delete</SubmitButton>
              </ActionForm>
            </div>

            <details>
              <summary className="cursor-pointer text-sm font-medium text-brand-600">Edit {C.toLowerCase()}</summary>
              <ActionForm action={saveCommittee} className="mt-3 space-y-3">
                <CommitteeFields c={c} />
                <SubmitButton>Save</SubmitButton>
              </ActionForm>
            </details>

            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{P}</th>
                    <th>Tier</th>
                    <th>Seats</th>
                    <th>Reserved</th>
                    <th>Picks</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {ps.map((p) => (
                    <tr key={p.id} className={p.active ? "" : "text-slate-400"}>
                      <td>
                        <div className="font-medium">{p.name}</div>
                        {p.description && <div className="text-xs text-slate-500">{p.description}</div>}
                        <details className="mt-1">
                          <summary className="cursor-pointer text-xs text-brand-600">Edit</summary>
                          <ActionForm action={savePortfolio} className="mt-2 space-y-2 rounded-lg bg-slate-50 p-3">
                            <PortfolioFields p={p} committeeId={c.id} />
                            <SubmitButton className="btn-primary btn-sm">Save</SubmitButton>
                          </ActionForm>
                        </details>
                      </td>
                      <td>{TIER_LABEL[p.tier]}</td>
                      <td>{p.seats}</td>
                      <td>{p.reserved_for_first_timers ? "Yes" : ""}</td>
                      <td>{prefCount.get(p.id) ?? 0}</td>
                      <td>
                        <ActionForm
                          action={deletePortfolio}
                          confirm={
                            (prefCount.get(p.id) ?? 0) + (allocCount.get(p.id) ?? 0) > 0
                              ? `Warning: ${prefCount.get(p.id) ?? 0} registration preference(s) and ${allocCount.get(p.id) ?? 0} allocation(s) reference ${p.name}. Preferences will switch to "Any ${P.toLowerCase()}" and allocations will lose this ${P.toLowerCase()}. Consider marking it inactive instead. Delete anyway?`
                              : `Delete ${p.name}?`
                          }
                        >
                          <input type="hidden" name="id" value={p.id} />
                          <SubmitButton className="btn-secondary btn-sm">Delete</SubmitButton>
                        </ActionForm>
                      </td>
                    </tr>
                  ))}
                  {ps.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-slate-500">No {P.toLowerCase()}s yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <details>
              <summary className="cursor-pointer text-sm font-medium text-brand-600">Add a {P.toLowerCase()}</summary>
              <ActionForm action={savePortfolio} className="mt-3 space-y-3 rounded-lg bg-slate-50 p-3" resetOnSuccess>
                <PortfolioFields committeeId={c.id} />
                <SubmitButton>Add {P.toLowerCase()}</SubmitButton>
              </ActionForm>
            </details>
          </section>
        );
      })}
    </div>
  );
}
