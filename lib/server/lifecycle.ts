import "server-only";
import { db } from "./supabase";
import { audit } from "./audit";
import { trySendEmailFor } from "./email";
import { getSettings } from "./settings";
import { placeHoldingCount } from "./data";

/**
 * Cancels a registration. Removes its allocation rows so the seat is free for later runs,
 * and sends the cancellation email. `by` is the admin email or "delegate".
 */
export async function cancelRegistration(id: string, by: string) {
  const { data: before, error } = await db().from("registrations").select("id, status, name").eq("id", id).single();
  if (error || !before) throw new Error("Registration not found.");
  if (before.status === "cancelled") return;
  const { data: allocs } = await db().from("allocations").select("id, run_id, portfolio_id, released").eq("registration_id", id);
  await db().from("allocations").delete().eq("registration_id", id);
  const { error: e2 } = await db().from("registrations").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id);
  if (e2) throw new Error(e2.message);
  await audit(by, "cancel", "registration", id, { status: before.status, allocations: allocs ?? [] }, { status: "cancelled" });
  await trySendEmailFor(id, "cancellation");
}

export async function restoreRegistration(id: string, by: string) {
  const { data: before } = await db().from("registrations").select("status").eq("id", id).single();
  if (before?.status !== "cancelled") throw new Error("Only cancelled registrations can be restored.");
  const s = await getSettings();
  const held = await placeHoldingCount();
  const status = held >= s.registration_cap ? "waitlisted" : "registered";
  await db().from("registrations").update({ status, was_waitlisted: status === "waitlisted" ? true : undefined }).eq("id", id);
  await audit(by, "restore", "registration", id, before, { status });
  return status;
}

export async function promoteFromWaitlist(id: string, by: string) {
  const { data: before } = await db().from("registrations").select("status").eq("id", id).single();
  if (before?.status !== "waitlisted") throw new Error("This registration is not on the waitlist.");
  const { error } = await db().from("registrations").update({ status: "registered", was_waitlisted: true, carry_over: true }).eq("id", id);
  if (error) throw new Error(error.message);
  await audit(by, "promote_from_waitlist", "registration", id, before, { status: "registered" });
}

export async function markPaid(id: string, by: string) {
  const { data: before } = await db().from("registrations").select("status").eq("id", id).single();
  if (!before) throw new Error("Registration not found.");
  if (before.status !== "registered") throw new Error(`Only registered rows can be marked paid (this one is ${before.status}).`);
  const { error } = await db().from("registrations").update({ status: "paid", updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
  await audit(by, "mark_paid", "registration", id, before, { status: "paid" });
  return trySendEmailFor(id, "payment_verified");
}

/** Suggestion for the admin: free places exist and someone is waiting. */
export async function waitlistSuggestion(): Promise<{ freePlaces: number; next: { id: string; name: string; email: string; created_at: string } | null; waiting: number }> {
  const s = await getSettings();
  const held = await placeHoldingCount();
  const { data, count } = await db()
    .from("registrations")
    .select("id, name, email, created_at", { count: "exact" })
    .eq("status", "waitlisted")
    .eq("is_test", false)
    .order("created_at")
    .limit(1);
  return { freePlaces: Math.max(0, s.registration_cap - held), next: data?.[0] ?? null, waiting: count ?? 0 };
}
