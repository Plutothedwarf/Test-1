import Link from "next/link";
import { db, BUCKET } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { loadCommittees, loadPortfolios, loadWaves, loadTeam } from "@/lib/server/data";
import { waitlistSuggestion } from "@/lib/server/lifecycle";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { fmtDate } from "@/lib/format";
import { FLAG_LABEL, STATUS_STYLE, type Registration, type Committee, type Portfolio, type Wave } from "@/lib/types";
import {
  markPaidAction,
  unmarkPaidAction,
  cancelAction,
  restoreAction,
  promoteAction,
  certificateAction,
  saveNotes,
  updateRegistration,
  reassignReferral,
  addManual,
} from "./actions";

export const dynamic = "force-dynamic";

type Pref = { rank: number; committee_id: string; portfolio_id: string | null };
type Row = Registration & { preferences: Pref[] };


type SP = { q?: string; status?: string; college?: string; committee?: string; wave?: string; view?: string; test?: string };

export default async function RegistrationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const view = sp.view ?? "all";
  const [s, committees, portfolios, waves, team, suggestion, regRes, allocRes] = await Promise.all([
    getSettings(),
    loadCommittees(),
    loadPortfolios(),
    loadWaves(),
    loadTeam(),
    waitlistSuggestion(),
    db().from("registrations").select("*, preferences(rank, committee_id, portfolio_id)").order("created_at", { ascending: false }).limit(2000),
    db().from("allocations").select("registration_id, portfolio_id, released, allocation_runs!inner(status)").eq("allocation_runs.status", "finalized"),
  ]);
  const all = (regRes.data ?? []) as Row[];
  const allocByReg = new Map<string, { portfolio_id: string | null; released: boolean }>();
  for (const a of (allocRes.data ?? []) as unknown as { registration_id: string; portfolio_id: string | null; released: boolean }[]) {
    allocByReg.set(a.registration_id, a);
  }
  const portById = new Map(portfolios.map((p) => [p.id, p]));
  const comById = new Map(committees.map((c) => [c.id, c]));

  const q = (sp.q ?? "").trim().toLowerCase();
  let rows = all.filter((r) => (sp.test === "1" ? true : !r.is_test));
  if (q) rows = rows.filter((r) => [r.name, r.email, r.phone, r.transaction_id ?? "", r.college].some((v) => v.toLowerCase().includes(q)));
  if (sp.status) rows = rows.filter((r) => r.status === sp.status);
  if (sp.college === "somaiya") rows = rows.filter((r) => r.is_somaiya);
  else if (sp.college === "outside") rows = rows.filter((r) => !r.is_somaiya);
  else if (sp.college) rows = rows.filter((r) => r.college === sp.college);
  if (sp.wave) rows = rows.filter((r) => r.wave_id === sp.wave);
  if (sp.committee) {
    rows = rows.filter((r) => {
      const first = r.preferences.find((p) => p.rank === 1)?.committee_id;
      const alloc = allocByReg.get(r.id)?.portfolio_id;
      return first === sp.committee || (alloc && portById.get(alloc)?.committee_id === sp.committee);
    });
  }
  if (view === "certs") rows = rows.filter((r) => r.certificate_status === "pending");
  if (view === "flagged") rows = rows.filter((r) => r.flags.length > 0);

  // Signed URLs for thumbnails and certificates (admins only, short lived).
  const paths = rows.flatMap((r) => [r.screenshot_path, r.certificate_path]).filter((p): p is string => Boolean(p));
  const signed = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 200) {
    const chunk = paths.slice(i, i + 200);
    const { data } = await db().storage.from(BUCKET).createSignedUrls(chunk, 900);
    for (const d of data ?? []) if (d.path && d.signedUrl) signed.set(d.path, d.signedUrl);
  }

  const certPending = all.filter((r) => !r.is_test && r.certificate_status === "pending").length;
  const flagged = all.filter((r) => !r.is_test && r.flags.length > 0).length;
  const colleges = [...new Set(all.map((r) => r.college))].sort();
  const C = s.label_committee;
  const P = s.label_portfolio;
  const qs = (patch: Partial<SP>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) u.set(k, v);
    return `?${u.toString()}`;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>Registrations</h1>
        <a className="btn-secondary btn-sm no-underline" href="/api/admin/export?type=full">Export CSV</a>
      </div>

      {suggestion.next && suggestion.freePlaces > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          <span>
            {suggestion.freePlaces} place{suggestion.freePlaces > 1 ? "s" : ""} free and {suggestion.waiting} waiting. Next on the waitlist: <b>{suggestion.next.name}</b> ({suggestion.next.email})
          </span>
          <ActionForm action={promoteAction}>
            <input type="hidden" name="id" value={suggestion.next.id} />
            <SubmitButton className="btn-primary btn-sm">Promote from waitlist</SubmitButton>
          </ActionForm>
        </div>
      )}

      <nav className="flex flex-wrap gap-2 text-sm">
        <Link href={qs({ view: "all" })} className={`btn-sm btn ${view === "all" ? "bg-brand-600 text-white" : "btn-secondary"} no-underline`}>All</Link>
        <Link href={qs({ view: "certs" })} className={`btn-sm btn ${view === "certs" ? "bg-brand-600 text-white" : "btn-secondary"} no-underline`}>
          Certificate review ({certPending})
        </Link>
        <Link href={qs({ view: "flagged" })} className={`btn-sm btn ${view === "flagged" ? "bg-brand-600 text-white" : "btn-secondary"} no-underline`}>
          Flagged ({flagged})
        </Link>
      </nav>

      <form className="card grid gap-2 sm:grid-cols-3 lg:grid-cols-7" method="get">
        <input type="hidden" name="view" value={view} />
        <input name="q" defaultValue={sp.q} placeholder="Search name, email, phone, txn" className="input lg:col-span-2" />
        <select name="status" defaultValue={sp.status ?? ""} className="input">
          <option value="">All statuses</option>
          {["registered", "paid", "allocated", "waitlisted", "cancelled"].map((x) => (
            <option key={x} value={x}>{x}</option>
          ))}
        </select>
        <select name="college" defaultValue={sp.college ?? ""} className="input">
          <option value="">All colleges</option>
          <option value="somaiya">Somaiya only</option>
          <option value="outside">Outside only</option>
          {colleges.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select name="committee" defaultValue={sp.committee ?? ""} className="input">
          <option value="">All {C.toLowerCase()}s</option>
          {committees.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select name="wave" defaultValue={sp.wave ?? ""} className="input">
          <option value="">All waves</option>
          {waves.map((w) => (
            <option key={w.id} value={w.id}>{w.name}</option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" name="test" value="1" defaultChecked={sp.test === "1"} /> Test rows
          </label>
          <button className="btn-primary btn-sm">Filter</button>
        </div>
      </form>

      <p className="text-sm text-slate-600">{rows.length} shown. {C} filter matches first choice or allocated {C.toLowerCase()}.</p>

      <div className="space-y-3">
        {rows.map((r) => {
          const alloc = allocByReg.get(r.id);
          const allocPort = alloc?.portfolio_id ? portById.get(alloc.portfolio_id) : undefined;
          const shot = r.screenshot_path ? signed.get(r.screenshot_path) : undefined;
          const cert = r.certificate_path ? signed.get(r.certificate_path) : undefined;
          const prefs = [...r.preferences].sort((a, b) => a.rank - b.rank);
          return (
            <article key={r.id} className={`card ${r.is_test ? "border-dashed" : ""}`}>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{r.name}</span>
                    <span className={`badge ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                    {r.is_test && <span className="badge bg-purple-100 text-purple-800">test</span>}
                    {r.first_timer && <span className="badge bg-sky-100 text-sky-800">first-timer</span>}
                    {r.flags.map((f) => (
                      <span key={f} className="badge bg-red-100 text-red-700">{FLAG_LABEL[f] ?? f}</span>
                    ))}
                  </div>
                  <div className="text-sm text-slate-600">
                    {r.email} · {r.phone} · {r.college} {r.is_somaiya && "(Somaiya)"}
                  </div>
                  <div className="text-xs text-slate-500">
                    {fmtDate(r.created_at)} · Rs {r.amount_due}
                    {!r.first_timer && ` · ${r.past_events_count} events, ${r.awards_count} awards${r.held_chair_role ? ", held a role" : ""}`}
                    {r.referral_code && ` · ref ${r.referral_code}`}
                  </div>
                  <ol className="mt-1 list-inside list-decimal text-sm">
                    {prefs.map((p) => (
                      <li key={p.rank}>
                        {comById.get(p.committee_id)?.name ?? "?"}: {p.portfolio_id ? portById.get(p.portfolio_id)?.name ?? "?" : `Any ${P.toLowerCase()}`}
                      </li>
                    ))}
                  </ol>
                  {allocPort && (
                    <p className="text-sm">
                      Allocated: <b>{comById.get(allocPort.committee_id)?.name}</b>, {allocPort.name} {alloc?.released ? "(released)" : "(not released)"}
                    </p>
                  )}
                  {r.experience_text && <p className="text-xs italic text-slate-600">&ldquo;{r.experience_text}&rdquo;</p>}
                </div>

                <div className="flex shrink-0 items-start gap-3">
                  <div className="text-sm">
                    <div className="text-xs text-slate-500">Transaction ID</div>
                    <div className="font-mono">{r.transaction_id ?? "none"}</div>
                  </div>
                  {shot ? (
                    <a href={shot} target="_blank" rel="noreferrer" title="Open full size">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={shot} alt="Payment screenshot" className="h-20 w-16 rounded border object-cover" />
                    </a>
                  ) : (
                    <div className="flex h-20 w-16 items-center justify-center rounded border text-center text-xs text-slate-400">No shot</div>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {r.status === "registered" && (
                  <ActionForm action={markPaidAction} confirm={`Mark ${r.name} as paid? This sends the payment verified email.`}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton className="btn-primary btn-sm">Mark Paid</SubmitButton>
                  </ActionForm>
                )}
                {r.status === "paid" && (
                  <ActionForm action={unmarkPaidAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton className="btn-secondary btn-sm">Undo paid</SubmitButton>
                  </ActionForm>
                )}
                {r.status === "waitlisted" && (
                  <ActionForm action={promoteAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton className="btn-secondary btn-sm">Promote from waitlist</SubmitButton>
                  </ActionForm>
                )}
                {r.status !== "cancelled" ? (
                  <ActionForm action={cancelAction} confirm={`Cancel ${r.name}? Their seat is freed and a cancellation email is sent.`}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton className="btn-secondary btn-sm">Cancel</SubmitButton>
                  </ActionForm>
                ) : (
                  <ActionForm action={restoreAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton className="btn-secondary btn-sm">Restore</SubmitButton>
                  </ActionForm>
                )}
                {r.certificate_path && (
                  <span className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2 py-1 text-sm">
                    {cert && <a href={cert} target="_blank" rel="noreferrer">Certificate</a>}
                    <span className="text-xs text-slate-500">({r.certificate_status})</span>
                    {r.certificate_status !== "approved" && (
                      <ActionForm action={certificateAction}>
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="decision" value="approved" />
                        <SubmitButton className="btn-primary btn-sm">Approve</SubmitButton>
                      </ActionForm>
                    )}
                    {r.certificate_status !== "rejected" && (
                      <ActionForm action={certificateAction}>
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="decision" value="rejected" />
                        <SubmitButton className="btn-danger btn-sm">Reject</SubmitButton>
                      </ActionForm>
                    )}
                  </span>
                )}
                <a href={`/status/${r.status_token}`} target="_blank" rel="noreferrer" className="text-xs">Status page</a>
              </div>

              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-brand-600">Notes, edit, referral</summary>
                <div className="mt-3 grid gap-4 lg:grid-cols-2">
                  <ActionForm action={saveNotes} className="space-y-2">
                    <input type="hidden" name="id" value={r.id} />
                    <label className="label">Admin notes (refunds, follow ups)</label>
                    <textarea name="admin_notes" className="input" rows={3} defaultValue={r.admin_notes} />
                    <SubmitButton className="btn-secondary btn-sm">Save notes</SubmitButton>
                  </ActionForm>
                  <ActionForm action={reassignReferral} className="space-y-2">
                    <input type="hidden" name="id" value={r.id} />
                    <label className="label">Referred by (team member)</label>
                    <select name="referral_code" defaultValue={r.referral_code ?? ""} className="input">
                      <option value="">Nobody</option>
                      {team.map((t) => (
                        <option key={t.id} value={t.referral_code}>{t.name} ({t.referral_code})</option>
                      ))}
                    </select>
                    {r.referred_by_dropdown && <p className="help">Dropdown answer: {r.referred_by_dropdown}</p>}
                    <SubmitButton className="btn-secondary btn-sm">Reassign</SubmitButton>
                  </ActionForm>
                </div>
                <ActionForm action={updateRegistration} className="mt-4 space-y-3 rounded-lg bg-slate-50 p-3">
                  <input type="hidden" name="id" value={r.id} />
                  <RegFields r={r} committees={committees} portfolios={portfolios} waves={waves} labels={{ C, P }} />
                  <SubmitButton className="btn-primary btn-sm">Save changes</SubmitButton>
                </ActionForm>
              </details>
            </article>
          );
        })}
      </div>

      <details className="card">
        <summary className="cursor-pointer font-semibold">Add a registration manually</summary>
        <ActionForm action={addManual} className="mt-4 space-y-3" resetOnSuccess>
          <RegFields committees={committees} portfolios={portfolios} waves={waves} labels={{ C, P }} manual />
          <SubmitButton>Add registration</SubmitButton>
        </ActionForm>
      </details>
    </div>
  );
}

function RegFields({
  r,
  committees,
  portfolios,
  waves,
  labels,
  manual,
}: {
  r?: Row;
  committees: Committee[];
  portfolios: Portfolio[];
  waves: Wave[];
  labels: { C: string; P: string };
  manual?: boolean;
}) {
  const prefs = r ? [...r.preferences].sort((a, b) => a.rank - b.rank) : [];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label className="label">Name</label>
        <input name="name" className="input" defaultValue={r?.name} required />
      </div>
      <div>
        <label className="label">Email</label>
        <input name="email" type="email" className="input" defaultValue={r?.email} required />
      </div>
      <div>
        <label className="label">Phone</label>
        <input name="phone" className="input" defaultValue={r?.phone} required />
      </div>
      <div>
        <label className="label">College</label>
        <input name="college" className="input" defaultValue={r?.college} required />
      </div>
      <div>
        <label className="label">First-timer</label>
        <select name="first_timer" className="input" defaultValue={r ? (r.first_timer ? "yes" : "no") : "yes"}>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </div>
      <div>
        <label className="label">Past events</label>
        <input name="past_events_count" type="number" min={0} className="input" defaultValue={r?.past_events_count ?? 0} />
      </div>
      <div>
        <label className="label">Awards</label>
        <input name="awards_count" type="number" min={0} className="input" defaultValue={r?.awards_count ?? 0} />
      </div>
      <div>
        <label className="label">Held a role</label>
        <select name="held_chair_role" className="input" defaultValue={r?.held_chair_role ? "yes" : "no"}>
          <option value="no">No</option>
          <option value="yes">Yes</option>
        </select>
      </div>
      <div>
        <label className="label">Transaction ID</label>
        <input name="transaction_id" className="input font-mono" defaultValue={r?.transaction_id ?? ""} pattern="\d{12}" />
      </div>
      {!manual && (
        <div>
          <label className="label">Amount due (Rs)</label>
          <input name="amount_due" type="number" min={0} className="input" defaultValue={r?.amount_due} />
        </div>
      )}
      <div>
        <label className="label">Wave</label>
        <select name="wave_id" className="input" defaultValue={r?.wave_id ?? waves.find((w) => w.status === "open")?.id ?? ""}>
          <option value="">None</option>
          {waves.map((w) => (
            <option key={w.id} value={w.id}>{w.name}</option>
          ))}
        </select>
      </div>
      {manual && (
        <>
          <div>
            <label className="label">Status</label>
            <select name="status" className="input" defaultValue="registered">
              <option value="registered">Registered</option>
              <option value="paid">Paid</option>
              <option value="waitlisted">Waitlisted</option>
            </select>
          </div>
          <div>
            <label className="label">Payment screenshot (optional)</label>
            <input type="file" name="screenshot" accept="image/*" className="text-sm" />
          </div>
        </>
      )}
      <div className="sm:col-span-2 lg:col-span-4">
        <label className="label">Experience text</label>
        <textarea name="experience_text" className="input" rows={2} defaultValue={r?.experience_text} />
      </div>
      {[1, 2, 3, 4].map((rank) => {
        const p = prefs.find((x) => x.rank === rank);
        return (
          <div key={rank} className="space-y-1">
            <label className="label">Preference {rank}</label>
            <select name={`pref_${rank}_committee`} className="input" defaultValue={p?.committee_id ?? ""}>
              <option value="">None</option>
              {committees.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select name={`pref_${rank}_portfolio`} className="input" defaultValue={p?.portfolio_id ?? ""}>
              <option value="">Any {labels.P.toLowerCase()}</option>
              {committees.map((c) => (
                <optgroup key={c.id} label={c.name}>
                  {portfolios
                    .filter((x) => x.committee_id === c.id)
                    .map((x) => (
                      <option key={x.id} value={x.id}>{x.name}</option>
                    ))}
                </optgroup>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}
