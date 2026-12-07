import "server-only";
import { getSettings } from "./settings";

export type MailerResponse = { ok: boolean; error?: string; [k: string]: unknown };

async function mailerUrl(): Promise<string> {
  const s = await getSettings();
  const url = (s.mailer_url || process.env.MAILER_URL || "").trim();
  if (!url) throw new Error("Mailer URL is not set. Add it in Settings or the MAILER_URL environment variable.");
  return url;
}

/** Calls the Apps Script web app. Apps Script answers POST with a redirect, which fetch follows. */
export async function callMailer(action: "ping" | "quota" | "send_email" | "sync_sheet", payload: Record<string, unknown> = {}): Promise<MailerResponse> {
  const secret = process.env.MAILER_SECRET;
  if (!secret) throw new Error("MAILER_SECRET is not set.");
  const url = await mailerUrl();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ secret, action, ...payload }),
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as MailerResponse;
  } catch {
    // Apps Script returns an HTML page when the deployment is wrong or access is restricted.
    return { ok: false, error: `Mailer did not return JSON (HTTP ${res.status}). Check the deployment access is "Anyone".` };
  }
}

export async function mailerQuota(): Promise<number | null> {
  try {
    const r = await callMailer("quota");
    return r.ok ? Number(r.remaining) : null;
  } catch {
    return null;
  }
}

export async function sendRawEmail(to: string, subject: string, html: string): Promise<MailerResponse> {
  const s = await getSettings();
  return callMailer("send_email", {
    to,
    subject,
    html,
    name: s.email_sender_name,
    replyTo: s.contact_email || undefined,
  });
}
