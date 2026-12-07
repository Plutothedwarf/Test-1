"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/supabase";
import { generateReferralCode, newToken } from "@/lib/server/team";
import { ok, fail, type ActionResult } from "@/lib/action-result";

function refresh() {
  revalidatePath("/admin/team");
  revalidatePath("/");
}

export async function addMember(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const name = String(fd.get("name") ?? "").trim();
    if (name.length < 2) throw new Error("Name is required.");
    const referral_code = await generateReferralCode(name);
    const row = { name, referral_code, token: newToken(), active: true };
    const { data, error } = await db().from("team_members").insert(row).select("id").single();
    if (error) throw new Error(error.message);
    await audit(admin.email, "create", "team_member", data.id, null, { name, referral_code });
    refresh();
    return ok(`Added ${name} with code ${referral_code}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function updateMember(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = String(fd.get("id"));
    const name = String(fd.get("name") ?? "").trim();
    const active = fd.get("active") === "on";
    if (name.length < 2) throw new Error("Name is required.");
    const { data: before } = await db().from("team_members").select("name, active").eq("id", id).single();
    await db().from("team_members").update({ name, active }).eq("id", id);
    await audit(admin.email, "update", "team_member", id, before, { name, active });
    refresh();
    return ok("Saved.");
  } catch (e) {
    return fail(e);
  }
}

export async function regenerateToken(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = String(fd.get("id"));
    await db().from("team_members").update({ token: newToken() }).eq("id", id);
    await audit(admin.email, "regenerate_token", "team_member", id, null, null);
    refresh();
    return ok("New private link created. The old link no longer works.");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteMember(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = String(fd.get("id"));
    const { data: before } = await db().from("team_members").select("*").eq("id", id).single();
    await db().from("team_members").delete().eq("id", id);
    await audit(admin.email, "delete", "team_member", id, before, null);
    refresh();
    return ok("Deleted. Registrations keep the old code for history.");
  } catch (e) {
    return fail(e);
  }
}
