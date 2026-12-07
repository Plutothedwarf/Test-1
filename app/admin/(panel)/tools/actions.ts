"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { callMailer, sendRawEmail } from "@/lib/server/mailer";
import { getSettings } from "@/lib/server/settings";
import { syncSheetNow } from "@/lib/server/sheet";
import { loadRehearsal, deleteRehearsal } from "@/lib/server/rehearsal";
import { escapeHtml } from "@/lib/template";
import { ok, fail, type ActionResult } from "@/lib/action-result";

export async function testEmail(_p: ActionResult, _fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const s = await getSettings();
    const ping = await callMailer("ping");
    if (!ping.ok) throw new Error(`Mailer ping failed: ${ping.error ?? "unknown error"}`);
    const res = await sendRawEmail(
      admin.email,
      `[TEST] ${s.event_name} mailer check`,
      `<p>Hi ${escapeHtml(admin.name || admin.email)},</p><p>This is a test email from the ${escapeHtml(s.event_name)} admin panel. The mailer works.</p><p>Sent from: ${escapeHtml(String(ping.account ?? "unknown"))}</p>`,
    );
    if (!res.ok) throw new Error(res.error ?? "Send failed");
    await audit(admin.email, "test_email", "mailer", null, null, { to: admin.email });
    return ok(`Test email sent to ${admin.email} from ${String(ping.account ?? "the mailer account")}. Daily quota left: ${String(res.remaining ?? "unknown")}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function checkQuota(_p: ActionResult, _fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  try {
    const r = await callMailer("quota");
    if (!r.ok) throw new Error(r.error ?? "Mailer error");
    return ok(`Remaining daily email quota: ${String(r.remaining)}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function syncSheet(_p: ActionResult, _fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const r = await syncSheetNow();
    if (!r.ok) throw new Error(r.error ?? "Sheet sync failed");
    await audit(admin.email, "sheet_sync", "sheet", null, null, { rows: r.rows });
    return ok(`Synced ${r.rows} registrations.${r.url ? ` Sheet: ${r.url}` : ""}`);
  } catch (e) {
    return fail(e);
  }
}

export async function loadRehearsalAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const n = Math.min(400, Math.max(10, Number(fd.get("count") ?? 200) || 200));
    const r = await loadRehearsal(n);
    await audit(admin.email, "load_rehearsal", "registrations", null, null, r);
    revalidatePath("/admin", "layout");
    return ok(`Created ${r.created} test registrations in ${r.waveName}. They never receive emails.`);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRehearsalAction(_p: ActionResult, _fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const r = await deleteRehearsal();
    await audit(admin.email, "delete_rehearsal", "registrations", null, null, r);
    revalidatePath("/admin", "layout");
    return ok(`Deleted ${r.deleted} test registrations and ${r.runsRemoved} empty allocation run(s).`);
  } catch (e) {
    return fail(e);
  }
}
