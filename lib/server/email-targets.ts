import "server-only";
import { db, must } from "./supabase";
import type { EmailType } from "../template";

export type SendMode = "pending" | "resend";

/** Registration ids with a log row of this type in one of the given statuses. */
async function loggedIds(type: string, statuses: string[]): Promise<Set<string>> {
  const rows = must(await db().from("email_log").select("registration_id").eq("type", type).in("status", statuses).not("registration_id", "is", null)) as {
    registration_id: string;
  }[];
  return new Set(rows.map((r) => r.registration_id));
}

async function releasedAllocations(): Promise<{ registration_id: string; needs_resend: boolean }[]> {
  return must(
    await db()
      .from("allocations")
      .select("registration_id, needs_resend, allocation_runs!inner(status)")
      .eq("allocation_runs.status", "finalized")
      .eq("released", true)
      .not("portfolio_id", "is", null),
  ) as unknown as { registration_id: string; needs_resend: boolean }[];
}

/**
 * Who should get this email type in a bulk send.
 * Test rows are never targeted. Rows that already got it, or failed (retry is one by one), are skipped.
 */
export async function targetIds(type: EmailType, mode: SendMode = "pending"): Promise<string[]> {
  const regs = must(await db().from("registrations").select("id, status, created_at").eq("is_test", false).order("created_at")) as {
    id: string;
    status: string;
  }[];
  const live = regs.filter((r) => r.status !== "cancelled");

  if (type === "allocation" && mode === "resend") {
    const alloc = await releasedAllocations();
    const liveIds = new Set(live.map((r) => r.id));
    return alloc.filter((a) => a.needs_resend && liveIds.has(a.registration_id)).map((a) => a.registration_id);
  }

  const done = await loggedIds(type, ["sent", "failed", "skipped_test"]);
  let pool: string[];
  switch (type) {
    case "confirmation":
      pool = live.map((r) => r.id);
      break;
    case "payment_verified":
      pool = live.filter((r) => r.status === "paid" || r.status === "allocated").map((r) => r.id);
      break;
    case "allocation":
    case "reminder": {
      const alloc = new Set((await releasedAllocations()).map((a) => a.registration_id));
      pool = live.filter((r) => r.status === "allocated" && alloc.has(r.id)).map((r) => r.id);
      break;
    }
    case "cancellation":
      pool = regs.filter((r) => r.status === "cancelled").map((r) => r.id);
      break;
    default:
      pool = [];
  }
  return pool.filter((id) => !done.has(id));
}
