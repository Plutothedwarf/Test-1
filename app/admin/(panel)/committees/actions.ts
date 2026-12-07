"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import type { Tier } from "@/lib/types";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const int = (fd: FormData, k: string, def = 0) => {
  const v = fd.get(k);
  if (v === null || v === "") return def;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) throw new Error(`${k} must be a whole number.`);
  return n;
};

function refresh() {
  revalidatePath("/admin/committees");
  revalidatePath("/admin/waves");
  revalidatePath("/");
}

export async function saveCommittee(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = str(fd, "id");
    const row = {
      name: str(fd, "name"),
      agenda: str(fd, "agenda"),
      study_guide_url: str(fd, "study_guide_url"),
      delegate_cap: int(fd, "delegate_cap", 50),
      sort_order: int(fd, "sort_order", 0),
      active: fd.get("active") === "on",
    };
    if (!row.name) throw new Error("Name is required.");
    if (row.study_guide_url && !/^https?:\/\//.test(row.study_guide_url)) throw new Error("Study guide link must start with https://");
    if (id) {
      const { data: before } = await db().from("committees").select("*").eq("id", id).single();
      const { error } = await db().from("committees").update(row).eq("id", id);
      if (error) throw new Error(error.message);
      await audit(admin.email, "update", "committee", id, before, row);
    } else {
      const { data, error } = await db().from("committees").insert(row).select("id").single();
      if (error) throw new Error(error.message);
      await audit(admin.email, "create", "committee", data.id, null, row);
    }
    refresh();
    return ok(id ? "Saved." : "Added.");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCommittee(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = str(fd, "id");
    const { count } = await db().from("preferences").select("registration_id", { count: "exact", head: true }).eq("committee_id", id);
    if ((count ?? 0) > 0) {
      throw new Error(`${count} registration preference(s) point to this committee. Mark it inactive instead of deleting.`);
    }
    const { data: before } = await db().from("committees").select("*").eq("id", id).single();
    const { error } = await db().from("committees").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await audit(admin.email, "delete", "committee", id, before, null);
    refresh();
    return ok("Deleted.");
  } catch (e) {
    return fail(e);
  }
}

export async function savePortfolio(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = str(fd, "id");
    const tier = str(fd, "tier") as Tier;
    if (!["key", "standard", "general"].includes(tier)) throw new Error("Pick a tier.");
    const row = {
      committee_id: str(fd, "committee_id"),
      name: str(fd, "name"),
      description: str(fd, "description"),
      tier,
      seats: Math.max(1, int(fd, "seats", 1)),
      reserved_for_first_timers: tier === "standard" && fd.get("reserved_for_first_timers") === "on",
      sort_order: int(fd, "sort_order", 0),
      active: fd.get("active") === "on",
    };
    if (!row.name) throw new Error("Name is required.");
    if (!row.committee_id) throw new Error("Committee is required.");
    if (id) {
      const { data: before } = await db().from("portfolios").select("*").eq("id", id).single();
      const { error } = await db().from("portfolios").update(row).eq("id", id);
      if (error) throw new Error(error.message);
      await audit(admin.email, "update", "portfolio", id, before, row);
    } else {
      const { data, error } = await db().from("portfolios").insert(row).select("id").single();
      if (error) throw new Error(error.message);
      await audit(admin.email, "create", "portfolio", data.id, null, row);
    }
    refresh();
    return ok(id ? "Saved." : "Added.");
  } catch (e) {
    return fail(e);
  }
}

export async function deletePortfolio(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = str(fd, "id");
    const { data: before } = await db().from("portfolios").select("*").eq("id", id).single();
    // Preferences pointing here become "Any portfolio" (FK on delete set null).
    // Allocations pointing here lose their portfolio and need re-allocation.
    const { error } = await db().from("portfolios").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await audit(admin.email, "delete", "portfolio", id, before, null);
    refresh();
    return ok("Deleted.");
  } catch (e) {
    return fail(e);
  }
}

/**
 * Applies the reserved first-timer share to Standard portfolios in every committee.
 * Within each committee, Standard portfolios are taken from the end of the sort order
 * until the reserved seat count reaches the share. The rest are unreserved.
 */
export async function applyReservedShare(_p: ActionResult, _fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const s = await getSettings();
    const share = Math.min(100, Math.max(0, s.reserved_first_timer_share)) / 100;
    const { data, error } = await db()
      .from("portfolios")
      .select("id, committee_id, seats, sort_order, name, reserved_for_first_timers")
      .eq("tier", "standard")
      .eq("active", true)
      .order("sort_order", { ascending: false })
      .order("name", { ascending: false });
    if (error) throw new Error(error.message);
    const byCommittee = new Map<string, typeof data>();
    for (const p of data ?? []) {
      if (!byCommittee.has(p.committee_id)) byCommittee.set(p.committee_id, []);
      byCommittee.get(p.committee_id)!.push(p);
    }
    let reservedSeats = 0;
    let changed = 0;
    for (const list of byCommittee.values()) {
      const total = list.reduce((a, p) => a + p.seats, 0);
      const target = Math.round(total * share);
      let acc = 0;
      for (const p of list) {
        const reserve = acc < target && acc + p.seats <= target + Math.floor(p.seats / 2);
        if (reserve) acc += p.seats;
        if (reserve !== p.reserved_for_first_timers) {
          const { error: e2 } = await db().from("portfolios").update({ reserved_for_first_timers: reserve }).eq("id", p.id);
          if (e2) throw new Error(e2.message);
          changed++;
        }
      }
      reservedSeats += acc;
    }
    // Non standard portfolios can never be reserved.
    await db().from("portfolios").update({ reserved_for_first_timers: false }).neq("tier", "standard");
    await audit(admin.email, "apply_reserved_share", "portfolios", null, null, { share: s.reserved_first_timer_share, changed, reservedSeats });
    refresh();
    return ok(`Applied ${s.reserved_first_timer_share}% share. ${reservedSeats} Standard seats reserved, ${changed} portfolio(s) changed.`);
  } catch (e) {
    return fail(e);
  }
}
