import "server-only";
import { redirect } from "next/navigation";
import { authClient } from "./auth-client";
import { db } from "./supabase";

export type Admin = { email: string; name: string };

/** Returns the signed in user's email, or null. Validates the session with Supabase Auth. */
export async function currentUserEmail(): Promise<string | null> {
  const supabase = await authClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.email?.toLowerCase() ?? null;
}

/** Returns the admin row if the signed in user is on the allowlist, else null. */
export async function getAdmin(): Promise<Admin | null> {
  const email = await currentUserEmail();
  if (!email) return null;
  const { data } = await db().from("admins").select("email,name").eq("email", email).maybeSingle();
  return data ? { email: String(data.email), name: data.name ?? "" } : null;
}

/**
 * Use at the top of every admin page and every admin server action or route.
 * Checks the allowlist on every request.
 */
export async function requireAdmin(): Promise<Admin> {
  const email = await currentUserEmail();
  if (!email) redirect("/admin/login");
  const admin = await getAdmin();
  if (!admin) redirect("/admin/denied");
  return admin;
}

/** Variant for API routes: returns null instead of redirecting. */
export async function adminOrNull(): Promise<Admin | null> {
  try {
    return await getAdmin();
  } catch {
    return null;
  }
}
