import { db } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { loadCommittees } from "@/lib/server/data";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { testEmail, checkQuota, syncSheet, loadRehearsalAction, deleteRehearsalAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ToolsPage() {
  const [s, committees, testCount] = await Promise.all([
    getSettings(),
    loadCommittees(),
    db().from("registrations").select("id", { count: "exact", head: true }).eq("is_test", true),
  ]);
  const C = s.label_committee;
  return (
    <div className="max-w-4xl space-y-6">
      <h1>Tools</h1>

      <section className="card space-y-3">
        <h2>Mailer</h2>
        <p className="text-sm text-slate-600">Sends through the Apps Script web app in the debsoc account.</p>
        <div className="flex flex-wrap gap-4">
          <ActionForm action={testEmail}>
            <SubmitButton>Send test email to me</SubmitButton>
          </ActionForm>
          <ActionForm action={checkQuota}>
            <SubmitButton className="btn-secondary">Show remaining quota</SubmitButton>
          </ActionForm>
        </div>
      </section>

      <section className="card space-y-3">
        <h2>Google Sheet</h2>
        <p className="text-sm text-slate-600">Writes Registrations, Allocations and Leaderboard tabs. Also runs every 6 hours from GitHub Actions. Test rows are left out.</p>
        <ActionForm action={syncSheet}>
          <SubmitButton>Sync to Sheet now</SubmitButton>
        </ActionForm>
      </section>

      <section className="card space-y-3">
        <h2>Export CSV</h2>
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary no-underline" href="/api/admin/export?type=full">Full export</a>
          <a className="btn-secondary no-underline" href="/api/admin/export?type=chairs">All allocations (chairs)</a>
        </div>
        <div className="flex flex-wrap gap-2">
          {committees.map((c) => (
            <a key={c.id} className="btn-secondary btn-sm no-underline" href={`/api/admin/export?type=chairs&committee=${c.id}`}>
              {c.name}
            </a>
          ))}
        </div>
        <p className="help">Per {C.toLowerCase()} files list allocated delegates for the chairs. Add &amp;test=1 to a link to include test rows.</p>
      </section>

      <section className="card space-y-3">
        <h2>Rehearsal mode</h2>
        <p className="text-sm text-slate-600">
          Creates fake registrations flagged as test, with varied experience, preferences, colleges, some cancellations and a few duplicate transaction IDs. Test rows never receive emails. There are {testCount.count ?? 0} test rows now.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <ActionForm action={loadRehearsalAction} className="flex items-end gap-2" confirm="Create rehearsal data?">
            <div>
              <label className="label">How many</label>
              <input name="count" type="number" min={10} max={400} defaultValue={200} className="input w-24" />
            </div>
            <SubmitButton pendingText="Creating...">Load rehearsal data</SubmitButton>
          </ActionForm>
          <ActionForm action={deleteRehearsalAction} confirm="Delete ALL test registrations, their allocations and their email log rows?">
            <SubmitButton className="btn-danger" pendingText="Deleting...">Delete rehearsal data</SubmitButton>
          </ActionForm>
        </div>
      </section>
    </div>
  );
}
