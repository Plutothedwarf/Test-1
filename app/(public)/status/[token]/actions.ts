"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/server/supabase";
import { cancelRegistration } from "@/lib/server/lifecycle";
import { ok, fail, type ActionResult } from "@/lib/action-result";

/** Delegate self cancel. The private token is the only credential. */
export async function cancelByToken(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const token = String(fd.get("token") ?? "");
    if (!/^[a-f0-9]{16,64}$/.test(token)) throw new Error("Invalid link.");
    if (fd.get("confirm") !== "on") throw new Error("Please tick the box to confirm.");
    const { data } = await db().from("registrations").select("id, email, status").eq("status_token", token).maybeSingle();
    if (!data) throw new Error("Registration not found.");
    if (data.status === "cancelled") return ok("Already cancelled.");
    await cancelRegistration(data.id, `delegate:${data.email}`);
    revalidatePath(`/status/${token}`);
    return ok("Your registration has been cancelled.");
  } catch (e) {
    return fail(e);
  }
}
