"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { cancelRegistration, restoreRegistration, promoteFromWaitlist, markPaid } from "@/lib/server/lifecycle";
import { createRegistration, parseRegForm, isSomaiyaCollege, UserError } from "@/lib/server/registration";
import { ok, fail, type ActionResult } from "@/lib/action-result";

function refresh() {
  revalidatePath("/admin/registrations");
  revalidatePath("/admin");
  revalidatePath("/admin/team");
}

const id = (fd: FormData) => String(fd.get("id") ?? "");

export async function markPaidAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const r = await markPaid(id(fd), admin.email);
    refresh();
    const note = r.outcome === "sent" ? "Payment verified email sent." : r.outcome === "skipped_test" ? "Test row, no email." : `Email: ${r.outcome}.`;
    return ok(`Marked paid. ${note}`);
  } catch (e) {
    return fail(e);
  }
}

export async function unmarkPaidAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const { data: before } = await db().from("registrations").select("status").eq("id", id(fd)).single();
    if (before?.status !== "paid") throw new Error("Only paid rows can be set back to registered.");
    await db().from("registrations").update({ status: "registered" }).eq("id", id(fd));
    await audit(admin.email, "unmark_paid", "registration", id(fd), before, { status: "registered" });
    refresh();
    return ok("Set back to registered.");
  } catch (e) {
    return fail(e);
  }
}

export async function cancelAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    await cancelRegistration(id(fd), admin.email);
    refresh();
    return ok("Cancelled. Seat freed.");
  } catch (e) {
    return fail(e);
  }
}

export async function restoreAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const st = await restoreRegistration(id(fd), admin.email);
    refresh();
    return ok(`Restored as ${st}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function promoteAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    await promoteFromWaitlist(id(fd), admin.email);
    refresh();
    return ok("Promoted from the waitlist.");
  } catch (e) {
    return fail(e);
  }
}

export async function certificateAction(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const decision = String(fd.get("decision"));
    if (!["approved", "rejected", "pending"].includes(decision)) throw new Error("Bad decision.");
    const { data: before } = await db().from("registrations").select("certificate_status, certificate_path").eq("id", id(fd)).single();
    if (!before?.certificate_path) throw new Error("No certificate uploaded.");
    await db().from("registrations").update({ certificate_status: decision }).eq("id", id(fd));
    await audit(admin.email, `certificate_${decision}`, "registration", id(fd), { certificate_status: before.certificate_status }, { certificate_status: decision });
    refresh();
    return ok(`Certificate ${decision}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function saveNotes(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const notes = String(fd.get("admin_notes") ?? "").slice(0, 5000);
    const { data: before } = await db().from("registrations").select("admin_notes").eq("id", id(fd)).single();
    await db().from("registrations").update({ admin_notes: notes }).eq("id", id(fd));
    await audit(admin.email, "update_notes", "registration", id(fd), before, { admin_notes: notes });
    refresh();
    return ok("Notes saved.");
  } catch (e) {
    return fail(e);
  }
}

/** Inline edit of the main fields and preferences. */
export async function updateRegistration(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const regId = id(fd);
    const s = await getSettings();
    const { data: before } = await db().from("registrations").select("*, preferences(rank, committee_id, portfolio_id)").eq("id", regId).single();
    if (!before) throw new Error("Not found.");
    const input = parseRegForm(fd);
    if (input.name.length < 2) throw new Error("Name is required.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.email)) throw new Error("Valid email required.");
    if (input.transaction_id && !/^\d{12}$/.test(input.transaction_id)) throw new Error("Transaction ID must be 12 digits.");
    const isSomaiya = isSomaiyaCollege(s, input.college);
    const flags = new Set<string>(before.flags ?? []);
    if (isSomaiya && !input.email.endsWith("somaiya.edu")) flags.add("somaiya_email_mismatch");
    else flags.delete("somaiya_email_mismatch");
    if (input.transaction_id) {
      const { count } = await db().from("registrations").select("id", { count: "exact", head: true }).eq("transaction_id", input.transaction_id).neq("id", regId);
      if ((count ?? 0) > 0) flags.add("duplicate_txn");
      else flags.delete("duplicate_txn");
    } else flags.delete("duplicate_txn");

    const amount = Number(fd.get("amount_due"));
    const update = {
      name: input.name,
      email: input.email,
      phone: input.phone,
      college: input.college,
      is_somaiya: isSomaiya,
      first_timer: input.first_timer,
      past_events_count: input.past_events_count,
      awards_count: input.awards_count,
      held_chair_role: input.held_chair_role,
      experience_text: input.experience_text,
      transaction_id: input.transaction_id,
      amount_due: Number.isFinite(amount) && amount >= 0 ? Math.floor(amount) : before.amount_due,
      wave_id: String(fd.get("wave_id") ?? "") || null,
      flags: [...flags],
      updated_at: new Date().toISOString(),
    };
    const { error } = await db().from("registrations").update(update).eq("id", regId);
    if (error) throw new Error(error.code === "23505" ? "Another registration already uses this email." : error.message);

    // Preferences: replace if all four (or as many as given) are distinct.
    if (input.prefs.length) {
      if (new Set(input.prefs.map((p) => p.committee_id)).size !== input.prefs.length) throw new Error("Preferences must be different committees.");
      const { data: ports } = await db().from("portfolios").select("id, committee_id");
      for (const p of input.prefs) {
        if (p.portfolio_id && !ports?.some((x) => x.id === p.portfolio_id && x.committee_id === p.committee_id)) {
          throw new Error("A chosen portfolio does not belong to its committee.");
        }
      }
      await db().from("preferences").delete().eq("registration_id", regId);
      const { error: pe } = await db()
        .from("preferences")
        .insert(input.prefs.map((p, i) => ({ registration_id: regId, rank: i + 1, committee_id: p.committee_id, portfolio_id: p.portfolio_id })));
      if (pe) throw new Error(pe.message);
    }
    const { preferences: beforePrefs, ...beforeRow } = before;
    await audit(admin.email, "update", "registration", regId, { ...beforeRow, preferences: beforePrefs }, { ...update, preferences: input.prefs });
    refresh();
    return ok("Saved.");
  } catch (e) {
    return fail(e);
  }
}

export async function reassignReferral(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const code = String(fd.get("referral_code") ?? "").trim().toUpperCase() || null;
    if (code) {
      const { data } = await db().from("team_members").select("id").eq("referral_code", code).maybeSingle();
      if (!data) throw new Error("Unknown team member code.");
    }
    const { data: before } = await db().from("registrations").select("referral_code").eq("id", id(fd)).single();
    await db().from("registrations").update({ referral_code: code }).eq("id", id(fd));
    await audit(admin.email, "reassign_referral", "registration", id(fd), before, { referral_code: code });
    refresh();
    return ok("Referral updated.");
  } catch (e) {
    return fail(e);
  }
}

export async function addManual(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const input = parseRegForm(fd);
    input.consent = true;
    input.accepts_fourth_preference = true;
    const status = String(fd.get("status") ?? "registered");
    if (!["registered", "paid", "waitlisted"].includes(status)) throw new Error("Bad status.");
    const shot = fd.get("screenshot");
    const reg = await createRegistration(
      input,
      { screenshot: shot instanceof File && shot.size > 0 ? shot : null, certificate: null },
      { admin: true, waveId: String(fd.get("wave_id") ?? "") || null, status },
    );
    await audit(admin.email, "create_manual", "registration", reg.id, null, { ...input, status });
    refresh();
    return ok(`Added ${input.name}. No email was sent; use the Emails page if needed.`);
  } catch (e) {
    if (e instanceof UserError) return { ok: false, message: e.message };
    return fail(e);
  }
}
