import { loadTeam } from "@/lib/server/data";
import { referralStats } from "@/lib/server/team";
import { siteUrl } from "@/lib/server/settings";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import CopyButton from "@/components/CopyButton";
import { addMember, updateMember, regenerateToken, deleteMember } from "./actions";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const [team, stats] = await Promise.all([loadTeam(), referralStats()]);
  const base = siteUrl();
  const board = team
    .map((t) => ({ ...t, ...(stats.get(t.referral_code) ?? { total: 0, paid: 0, allocated: 0 }) }))
    .sort((a, b) => b.paid - a.paid || b.total - a.total || a.name.localeCompare(b.name));

  return (
    <div className="max-w-5xl space-y-6">
      <h1>Team and Leaderboard</h1>

      <section className="card space-y-3">
        <h2>Add a team member</h2>
        <ActionForm action={addMember} className="flex flex-col gap-2 sm:flex-row" resetOnSuccess>
          <input name="name" className="input sm:max-w-xs" placeholder="Name" required />
          <SubmitButton>Add</SubmitButton>
        </ActionForm>
        <p className="help">A short referral code and a private link are generated automatically. Reassign a registration from the Registrations page.</p>
      </section>

      <section className="card space-y-3">
        <h2>Leaderboard</h2>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Member</th>
                <th>Code</th>
                <th>Total</th>
                <th>Paid</th>
                <th>Allocated</th>
              </tr>
            </thead>
            <tbody>
              {board.map((t, i) => (
                <tr key={t.id} className={t.active ? "" : "text-slate-400"}>
                  <td>{i + 1}</td>
                  <td>{t.name}</td>
                  <td className="font-mono">{t.referral_code}</td>
                  <td>{t.total}</td>
                  <td className="font-semibold">{t.paid}</td>
                  <td>{t.allocated}</td>
                </tr>
              ))}
              {board.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-slate-500">No team members yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="help">Excludes test rows and cancelled registrations.</p>
      </section>

      <section className="space-y-3">
        <h2>Members and links</h2>
        {team.map((t) => {
          const refLink = `${base}/?ref=${t.referral_code}`;
          const privateLink = `${base}/team/${t.token}`;
          return (
            <div key={t.id} className="card space-y-3">
              <ActionForm action={updateMember} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={t.id} />
                <div>
                  <label className="label">Name</label>
                  <input name="name" className="input" defaultValue={t.name} />
                </div>
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <input type="checkbox" name="active" defaultChecked={t.active} /> Active
                </label>
                <SubmitButton className="btn-secondary btn-sm">Save</SubmitButton>
              </ActionForm>
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <div className="text-xs text-slate-500">Referral link (share publicly)</div>
                  <div className="flex items-center gap-2">
                    <code className="truncate">{refLink}</code>
                    <CopyButton text={refLink} />
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Private page (send only to {t.name})</div>
                  <div className="flex items-center gap-2">
                    <code className="truncate">{privateLink}</code>
                    <CopyButton text={privateLink} />
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <ActionForm action={regenerateToken} confirm="Create a new private link? The old one stops working.">
                  <input type="hidden" name="id" value={t.id} />
                  <SubmitButton className="btn-secondary btn-sm">New private link</SubmitButton>
                </ActionForm>
                <ActionForm action={deleteMember} confirm={`Delete ${t.name}?`}>
                  <input type="hidden" name="id" value={t.id} />
                  <SubmitButton className="btn-danger btn-sm">Delete</SubmitButton>
                </ActionForm>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
