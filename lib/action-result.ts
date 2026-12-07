export type ActionResult = { ok: boolean; message?: string; data?: unknown } | null;

export function ok(message = "Saved", data?: unknown): ActionResult {
  return { ok: true, message, data };
}

export function fail(e: unknown): ActionResult {
  const message = e instanceof Error ? e.message : typeof e === "string" ? e : "Something went wrong";
  return { ok: false, message };
}
