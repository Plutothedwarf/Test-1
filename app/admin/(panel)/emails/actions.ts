"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { sendEmailFor, sendTestTemplate, sleep } from "@/lib/server/email";
import { targetIds, type SendMode } from "@/lib/server/email-targets";
import { mailerQuota } from "@/lib/server/mailer";
import { EMAIL_TYPES, type EmailType } from "@/lib/template";
import { ok, fail, type ActionResult } from "@/lib/action-result";

const TYPES = EMAIL_TYPES.map((t) => t.type) as string[];

export async function saveTemplate(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const type = String(fd.get("type"));
    if (!TYPES.includes(type)) throw new Error("Unknown template.");
    const subject = String(fd.get("subject") ?? "").trim();
    const body_html = String(fd.get("body_html") ?? "");
    if (!subject || !body_html.trim()) throw new Error("Subject and body are required.");
    const { data: before } = await db().from("email_templates").select("subject, body_html").eq("type", type).maybeSingle();
    const { error } = await db().from("email_templates").upsert({ type, subject, body_html, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    await audit(admin.email, "update", "email_template", type, before, { subject, body_html });
    revalidatePath("/admin/emails");
    return ok("Template saved.");
  } catch (e) {
    return fail(e);
  }
}

/** Sends the template as currently typed in the editor to the signed in admin. */
export async function testSendTemplate(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const type = String(fd.get("type"));
    const subject = String(fd.get("subject") ?? "");
    const body_html = String(fd.get("body_html") ?? "");
    const res = await sendTestTemplate(type, admin.email, subject && body_html ? { subject, body_html } : undefined);
    if (!res.ok) throw new Error(res.error ?? "Mailer error");
    await audit(admin.email, "test_send", "email_template", type, null, { to: admin.email });
    return ok(`Test sent to ${admin.email}.`);
  } catch (e) {
    return fail(e);
  }
}

export type BatchResult = { ok: boolean; sent: number; failed: number; skipped: number; remaining: number; quota: number | null; error?: string };

/**
 * Sends one throttled batch. The admin page calls this repeatedly until remaining is 0,
 * so no single request runs long enough to hit the hosting time limit.
 */
export async function sendBatch(type: EmailType, mode: SendMode = "pending"): Promise<BatchResult> {
  const admin = await requireAdmin();
  try {
    if (!TYPES.includes(type)) throw new Error("Unknown type.");
    const s = await getSettings();
    const ids = await targetIds(type, mode);
    const batch = ids.slice(0, Math.max(1, s.email_batch_size));
    let sent = 0,
      failed = 0,
      skipped = 0;
    for (let i = 0; i < batch.length; i++) {
      const r = await sendEmailFor(batch[i], type, { force: mode === "resend", settings: s });
      if (r.outcome === "sent") sent++;
      else if (r.outcome === "failed") failed++;
      else skipped++;
      if (r.outcome === "failed" && /quota/i.test(r.error ?? "")) {
        throw new Error("Daily mail quota is exhausted. Try again tomorrow.");
      }
      if (i < batch.length - 1) await sleep(s.email_throttle_ms);
    }
    // In resend mode, rows that could not be sent still carry needs_resend; skipped ones must not loop forever.
    const remaining = (await targetIds(type, mode)).length;
    if (sent || failed) await audit(admin.email, "send_batch", "email", type, null, { mode, sent, failed, skipped });
    revalidatePath("/admin/emails");
    return { ok: true, sent, failed, skipped, remaining: sent + failed > 0 ? remaining : 0, quota: await mailerQuota() };
  } catch (e) {
    return { ok: false, sent: 0, failed: 0, skipped: 0, remaining: 0, quota: null, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function retryOne(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const regId = String(fd.get("registration_id"));
    const type = String(fd.get("type")) as EmailType;
    if (!TYPES.includes(type)) throw new Error("Unknown type.");
    const r = await sendEmailFor(regId, type);
    await audit(admin.email, "retry_email", "registration", regId, null, { type, outcome: r.outcome });
    revalidatePath("/admin/emails");
    if (r.outcome === "sent") return ok("Sent.");
    if (r.outcome === "skipped_duplicate") return ok("Already sent earlier. Nothing to do.");
    return { ok: false, message: `Not sent: ${r.outcome}${r.error ? ` (${r.error})` : ""}` };
  } catch (e) {
    return fail(e);
  }
}

/** Release: makes a finalized run visible to delegates. Emails follow via sendBatch("allocation"). */
export async function releaseRun(runId: string): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin();
  try {
    const { data: run } = await db().from("allocation_runs").select("status").eq("id", runId).single();
    if (run?.status !== "finalized") throw new Error("Finalize the run before releasing.");
    const { error, count } = await db()
      .from("allocations")
      .update({ released: true }, { count: "exact" })
      .eq("run_id", runId)
      .eq("released", false)
      .not("portfolio_id", "is", null);
    if (error) throw new Error(error.message);
    await audit(admin.email, "release", "allocation_run", runId, null, { released: count });
    revalidatePath("/admin/allocation");
    return { ok: true, message: `Released ${count ?? 0} allocation(s).` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
