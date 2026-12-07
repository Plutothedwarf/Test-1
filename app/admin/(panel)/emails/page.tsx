import { db } from "@/lib/server/supabase";
import { getSettings, siteUrl } from "@/lib/server/settings";
import { mailerQuota } from "@/lib/server/mailer";
import { targetIds } from "@/lib/server/email-targets";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import TemplateEditor from "@/components/admin/TemplateEditor";
import BatchSender from "@/components/admin/BatchSender";
import { EMAIL_TYPES, type TemplateVars } from "@/lib/template";
import { fmtDate } from "@/lib/format";
import { retryOne } from "./actions";

export const dynamic = "force-dynamic";

export default async function EmailsPage({ searchParams }: { searchParams: Promise<{ log?: string }> }) {
  const sp = await searchParams;
  const onlyFailed = sp.log === "failed";
  const [s, quota, templatesRes, logRes, counts, resendCount] = await Promise.all([
    getSettings(),
    mailerQuota(),
    db().from("email_templates").select("*"),
    (() => {
      let q = db().from("email_log").select("id, registration_id, type, status, error, to_email, sent_at, registrations(name)").order("sent_at", { ascending: false }).limit(300);
      if (onlyFailed) q = q.eq("status", "failed");
      return q;
    })(),
    Promise.all(EMAIL_TYPES.map(async (t) => [t.type, (await targetIds(t.type)).length] as const)),
    targetIds("allocation", "resend").then((x) => x.length),
  ]);
  const templates = new Map((templatesRes.data ?? []).map((t) => [t.type, t]));
  const pending = Object.fromEntries(counts);
  const sample: TemplateVars = {
    name: "Aarav Sharma",
    event_name: s.event_name,
    amount: String(s.fee_outside),
    status_link: `${siteUrl()}/status/sample`,
    committee: `Sample ${s.label_committee}`,
    portfolio: `Sample ${s.label_portfolio}`,
    agenda: "Sample agenda",
    study_guide_link: "https://drive.google.com/",
    committee_label: s.label_committee,
    portfolio_label: s.label_portfolio,
  };
  type LogRow = { id: number; registration_id: string | null; type: string; status: string; error: string | null; to_email: string | null; sent_at: string; registrations: { name: string } | null };
  const logs = (logRes.data ?? []) as unknown as LogRow[];

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>Emails</h1>
        <span className="badge bg-slate-200 text-slate-800">
          {quota === null ? "Mailer not reachable" : `Daily quota left: ${quota}`}
        </span>
      </div>

      <section className="card space-y-3">
        <h2>Bulk send</h2>
        <p className="text-sm text-slate-600">
          Sends in throttled batches of {s.email_batch_size}. Each delegate gets each type once. Test rows and rows that failed earlier are skipped (retry those one by one in the log).
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <BatchSender type="allocation" count={pending.allocation ?? 0} label="Allocation to released, not yet emailed" confirmText="Send allocation emails to everyone released who has not received one?" />
          <BatchSender type="allocation" mode="resend" count={resendCount} label="Corrected allocation, changed only" confirmText="Resend allocation emails only to delegates whose allocation changed after release?" />
          <BatchSender type="reminder" count={pending.reminder ?? 0} label="Reminder to allocated" confirmText="Send the reminder to every allocated delegate who has not had one?" />
          <BatchSender type="payment_verified" count={pending.payment_verified ?? 0} label="Payment verified, missing" />
          <BatchSender type="confirmation" count={pending.confirmation ?? 0} label="Confirmation, missing" />
          <BatchSender type="cancellation" count={pending.cancellation ?? 0} label="Cancellation, missing" />
        </div>
      </section>

      <section className="space-y-3">
        <h2>Templates</h2>
        {EMAIL_TYPES.map((t) => {
          const tpl = templates.get(t.type);
          return <TemplateEditor key={t.type} type={t.type} label={t.label} subject={tpl?.subject ?? ""} body={tpl?.body_html ?? ""} sample={sample} />;
        })}
        <p className="help">Study guides go out as the Drive link set on each {s.label_committee.toLowerCase()}, never as attachments.</p>
      </section>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Log</h2>
          <a href={onlyFailed ? "/admin/emails" : "/admin/emails?log=failed"} className="text-sm">{onlyFailed ? "Show all" : "Failed only"}</a>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>When</th>
                <th>To</th>
                <th>Type</th>
                <th>Status</th>
                <th>Error</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap text-xs">{fmtDate(l.sent_at)}</td>
                  <td>
                    <div>{l.registrations?.name ?? ""}</div>
                    <div className="text-xs text-slate-500">{l.to_email}</div>
                  </td>
                  <td>{l.type}</td>
                  <td>
                    <span className={`badge ${l.status === "sent" ? "bg-green-100 text-green-800" : l.status === "failed" ? "bg-red-100 text-red-700" : "bg-slate-200 text-slate-700"}`}>{l.status}</span>
                  </td>
                  <td className="max-w-xs text-xs text-red-700">{l.error}</td>
                  <td>
                    {l.status === "failed" && l.registration_id && !l.type.startsWith("test_") && (
                      <ActionForm action={retryOne}>
                        <input type="hidden" name="registration_id" value={l.registration_id} />
                        <input type="hidden" name="type" value={l.type} />
                        <SubmitButton className="btn-secondary btn-sm">Retry</SubmitButton>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-slate-500">Nothing yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
