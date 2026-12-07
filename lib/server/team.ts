import "server-only";
import { db } from "./supabase";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomChars(n: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

/** Short code: up to 3 letters of the name plus 3 random characters, unique. */
export async function generateReferralCode(name: string): Promise<string> {
  const prefix = name.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3) || "SYP";
  for (let i = 0; i < 20; i++) {
    const code = prefix + randomChars(3);
    const { data } = await db().from("team_members").select("id").eq("referral_code", code).maybeSingle();
    if (!data) return code;
  }
  throw new Error("Could not generate a unique code. Try again.");
}

export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type MemberStats = { total: number; paid: number; allocated: number };

/** Counts per referral code. Excludes test rows and cancelled registrations. */
export async function referralStats(): Promise<Map<string, MemberStats>> {
  const { data } = await db().from("registrations").select("referral_code, status").eq("is_test", false).not("referral_code", "is", null);
  const m = new Map<string, MemberStats>();
  for (const r of data ?? []) {
    if (r.status === "cancelled") continue;
    const v = m.get(r.referral_code) ?? { total: 0, paid: 0, allocated: 0 };
    v.total++;
    if (r.status === "paid" || r.status === "allocated") v.paid++;
    if (r.status === "allocated") v.allocated++;
    m.set(r.referral_code, v);
  }
  return m;
}
