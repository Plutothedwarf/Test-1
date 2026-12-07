import "server-only";
import { db } from "./supabase";
import { getSettings, siteUrl } from "./settings";
import { sendRawEmail } from "./mailer";
import { renderTemplate, type EmailType, type TemplateVars } from "../template";
import type { Settings } from "../settings-defaults";

export type DelegateAllocation = {
  allocation_id: string;
  run_id: string;
  released: boolean;
  needs_resend: boolean;
  portfolio_id: string;
  portfolio_name: string;
  committee_id: string;
  committee_name: string;
  agenda: string;
  study_guide_url: string;
};

/** The delegate's current allocation from the most recent finalized run, if any. */
export async function getDelegateAllocation(registrationId: string): Promise<DelegateAllocation | null> {
  const { data } = await db()
    .from("allocations")
    .select(
      "id, run_id, released, needs_resend, portfolio_id, allocation_runs!inner(status, created_at), portfolios(name, committee_id, committees(id, name, agenda, study_guide_url))",
    )
    .eq("registration_id", registrationId)
    .eq("allocation_runs.status", "finalized")
    .not("portfolio_id", "is", null);
  const rows = (data ?? []) as unknown as Array<{
    id: string;
    run_id: string;
    released: boolean;
    needs_resend: boolean;
    portfolio_id: string;
    allocation_runs: { status: string; created_at: string };
    portfolios: { name: string; committee_id: string; committees: { id: string; name: string; agenda: string; study_guide_url: string } } | null;
  }>;
  rows.sort((a, b) => (a.allocation_runs.created_at < b.allocation_runs.created_at ? 1 : -1));
  const r = rows[0];
  if (!r || !r.portfolios) return null;
  return {
    allocation_id: r.id,
    run_id: r.run_id,
    released: r.released,
    needs_resend: r.needs_resend,
    portfolio_id: r.portfolio_id,
    portfolio_name: r.portfolios.name,
    committee_id: r.portfolios.committees.id,
    committee_name: r.portfolios.committees.name,
    agenda: r.portfolios.committees.agenda,
    study_guide_url: r.portfolios.committees.study_guide_url,
  };
}

export function buildVars(
  s: Settings,
  reg: { name: string; amount_due: number; status_token: string },
  alloc: DelegateAllocation | null,
): TemplateVars {
  return {
    name: reg.name,
    event_name: s.event_name,
    amount: String(reg.amount_due),
    status_link: `${siteUrl()}/status/${reg.status_token}`,
    committee: alloc?.committee_name ?? "",
    portfolio: alloc?.portfolio_name ?? "",
    agenda: alloc?.agenda ?? "",
    study_guide_link: alloc?.study_guide_url ?? "",
    committee_label: s.label_committee,
    portfolio_label: s.label_portfolio,
  };
}

export async function getTemplate(type: string): Promise<{ subject: string; body_html: string }> {
  const { data, error } = await db().from("email_templates").select("subject, body_html").eq("type", type).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`No email template for type "${type}".`);
  return data;
}

export type SendOutcome = "sent" | "failed" | "skipped_test" | "skipped_duplicate" | "skipped_no_allocation";

async function log(registrationId: string | null, type: string, status: string, toEmail: string, error?: string) {
  await db().from("email_log").insert({ registration_id: registrationId, type, status, error: error ?? null, to_email: toEmail });
}

export async function alreadySent(registrationId: string, type: string): Promise<boolean> {
  const { count } = await db()
    .from("email_log")
    .select("id", { count: "exact", head: true })
    .eq("registration_id", registrationId)
    .eq("type", type)
    .eq("status", "sent");
  return (count ?? 0) > 0;
}

/**
 * Sends one templated email to one registration.
 * Never sends the same type twice unless `force` is set (used for corrected allocations).
 * Test rows are logged as skipped_test and never reach the mailer.
 */
export async function sendEmailFor(
  registrationId: string,
  type: EmailType,
  opts: { force?: boolean; settings?: Settings } = {},
): Promise<{ outcome: SendOutcome; error?: string }> {
  const s = opts.settings ?? (await getSettings());
  const { data: reg, error } = await db()
    .from("registrations")
    .select("id, name, email, amount_due, status_token, is_test")
    .eq("id", registrationId)
    .maybeSingle();
  if (error || !reg) return { outcome: "failed", error: error?.message ?? "Registration not found" };

  if (reg.is_test) {
    await log(reg.id, type, "skipped_test", reg.email);
    return { outcome: "skipped_test" };
  }
  if (!opts.force && (await alreadySent(reg.id, type))) return { outcome: "skipped_duplicate" };

  let alloc: DelegateAllocation | null = null;
  if (type === "allocation" || type === "reminder") {
    alloc = await getDelegateAllocation(reg.id);
    if (type === "allocation" && (!alloc || !alloc.released)) return { outcome: "skipped_no_allocation" };
  }

  try {
    const tpl = await getTemplate(type);
    const vars = buildVars(s, reg, alloc);
    const subject = renderTemplate(tpl.subject, vars, false);
    const html = renderTemplate(tpl.body_html, vars);
    const res = await sendRawEmail(reg.email, subject, html);
    if (!res.ok) {
      await log(reg.id, type, "failed", reg.email, res.error ?? "unknown error");
      return { outcome: "failed", error: res.error };
    }
    await log(reg.id, type, "sent", reg.email);
    if (type === "allocation" && alloc) {
      await db().from("allocations").update({ needs_resend: false }).eq("id", alloc.allocation_id);
    }
    return { outcome: "sent" };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await log(reg.id, type, "failed", reg.email, msg);
    return { outcome: "failed", error: msg };
  }
}

/** Fire and forget friendly wrapper: never throws. */
export async function trySendEmailFor(registrationId: string, type: EmailType, opts: { force?: boolean } = {}) {
  try {
    return await sendEmailFor(registrationId, type, opts);
  } catch (e) {
    console.error("email send failed", e);
    return { outcome: "failed" as const };
  }
}

/** Test send of a template to an arbitrary address with sample values. */
export async function sendTestTemplate(type: string, to: string, override?: { subject: string; body_html: string }) {
  const s = await getSettings();
  const tpl = override ?? (await getTemplate(type));
  const vars: TemplateVars = {
    name: "Test Delegate",
    event_name: s.event_name,
    amount: String(s.fee_outside),
    status_link: `${siteUrl()}/status/sample-token`,
    committee: `Sample ${s.label_committee}`,
    portfolio: `Sample ${s.label_portfolio}`,
    agenda: "Sample agenda",
    study_guide_link: "https://drive.google.com/",
    committee_label: s.label_committee,
    portfolio_label: s.label_portfolio,
  };
  const res = await sendRawEmail(to, "[TEST] " + renderTemplate(tpl.subject, vars, false), renderTemplate(tpl.body_html, vars));
  await log(null, `test_${type}`, res.ok ? "sent" : "failed", to, res.ok ? undefined : res.error);
  return res;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
