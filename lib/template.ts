// Client safe template renderer used by the server and by the admin preview.

export const PLACEHOLDERS = [
  "name",
  "committee",
  "portfolio",
  "agenda",
  "study_guide_link",
  "event_name",
  "status_link",
  "amount",
  "committee_label",
  "portfolio_label",
] as const;

export type TemplateVars = Partial<Record<(typeof PLACEHOLDERS)[number], string>>;

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Replaces {{key}} with HTML escaped values. Unknown placeholders become empty. */
export function renderTemplate(tpl: string, vars: TemplateVars, escape = true): string {
  return tpl.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, key: string) => {
    const v = (vars as Record<string, string | undefined>)[key] ?? "";
    return escape ? escapeHtml(v) : v;
  });
}

export const EMAIL_TYPES = [
  { type: "confirmation", label: "Registration confirmation" },
  { type: "payment_verified", label: "Payment verified" },
  { type: "allocation", label: "Allocation" },
  { type: "reminder", label: "Reminder" },
  { type: "cancellation", label: "Cancellation" },
] as const;

export type EmailType = (typeof EMAIL_TYPES)[number]["type"];
