export function fmtDate(s: string | null | undefined): string {
  if (!s) return "";
  return new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}

/** For <input type="datetime-local"> in IST. */
export function toLocalInput(s: string | null | undefined): string {
  if (!s) return "";
  const d = new Date(new Date(s).getTime() + 330 * 60000);
  return d.toISOString().slice(0, 16);
}

/** Parse a datetime-local value entered in IST. */
export function fromLocalInput(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(`${v}:00+05:30`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : Array.isArray(v) ? v.join("; ") : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n") + "\r\n";
}
