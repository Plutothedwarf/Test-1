"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { db } from "@/lib/server/supabase";
import { loadPortfolios, allWavePortfolios, takenSeats } from "@/lib/server/data";
import { fromLocalInput } from "@/lib/format";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import type { Tier } from "@/lib/types";

function refresh() {
  revalidatePath("/admin/waves");
  revalidatePath("/admin");
  revalidatePath("/");
}

export async function saveWave(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = String(fd.get("id") ?? "");
    const row = {
      name: String(fd.get("name") ?? "").trim(),
      opens_at: fromLocalInput(String(fd.get("opens_at") ?? "")),
      closes_at: fromLocalInput(String(fd.get("closes_at") ?? "")),
    };
    if (!row.name) throw new Error("Name is required.");
    if (row.opens_at && row.closes_at && row.opens_at > row.closes_at) throw new Error("Close time must be after open time.");
    if (id) {
      const { data: before } = await db().from("waves").select("*").eq("id", id).single();
      const { error } = await db().from("waves").update(row).eq("id", id);
      if (error) throw new Error(error.message);
      await audit(admin.email, "update", "wave", id, before, row);
    } else {
      const { data, error } = await db().from("waves").insert(row).select("id").single();
      if (error) throw new Error(error.message);
      await audit(admin.email, "create", "wave", data.id, null, row);
    }
    refresh();
    return ok(id ? "Saved." : "Wave created.");
  } catch (e) {
    return fail(e);
  }
}

export async function setWaveStatus(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = String(fd.get("id"));
    const status = String(fd.get("status"));
    if (!["draft", "open", "closed", "allocated"].includes(status)) throw new Error("Bad status.");
    const { data: before } = await db().from("waves").select("*").eq("id", id).single();
    if (status === "open") {
      // Only one wave can be open: close the others first.
      const { data: others } = await db().from("waves").select("id").eq("status", "open").neq("id", id);
      for (const o of others ?? []) {
        await db().from("waves").update({ status: "closed" }).eq("id", o.id);
        await audit(admin.email, "close", "wave", o.id, { status: "open" }, { status: "closed" });
      }
    }
    const { error } = await db().from("waves").update({ status }).eq("id", id);
    if (error) throw new Error(error.message);
    await audit(admin.email, "set_status", "wave", id, { status: before?.status }, { status });
    refresh();
    return ok(`Wave is now ${status}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteWave(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = String(fd.get("id"));
    const { count } = await db().from("registrations").select("id", { count: "exact", head: true }).eq("wave_id", id);
    if ((count ?? 0) > 0) throw new Error(`${count} registration(s) belong to this wave. It cannot be deleted. Close it instead.`);
    const { data: before } = await db().from("waves").select("*").eq("id", id).single();
    const { error } = await db().from("waves").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await audit(admin.email, "delete", "wave", id, before, null);
    refresh();
    return ok("Deleted.");
  } catch (e) {
    return fail(e);
  }
}

/** Replaces the set of released portfolios for a wave with the checked boxes. */
export async function saveWavePortfolios(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const waveId = String(fd.get("wave_id"));
    const chosen = new Set(fd.getAll("portfolio_id").map(String));
    const { data: current } = await db().from("wave_portfolios").select("portfolio_id").eq("wave_id", waveId);
    const cur = new Set((current ?? []).map((r) => r.portfolio_id));
    const add = [...chosen].filter((x) => !cur.has(x));
    const remove = [...cur].filter((x) => !chosen.has(x));
    if (add.length) {
      const { error } = await db().from("wave_portfolios").insert(add.map((portfolio_id) => ({ wave_id: waveId, portfolio_id })));
      if (error) throw new Error(error.message);
    }
    if (remove.length) {
      const { error } = await db().from("wave_portfolios").delete().eq("wave_id", waveId).in("portfolio_id", remove);
      if (error) throw new Error(error.message);
    }
    await audit(admin.email, "release_portfolios", "wave", waveId, { released: [...cur] }, { added: add, removed: remove });
    refresh();
    return ok(`Released ${chosen.size} portfolio(s). Added ${add.length}, removed ${remove.length}.`);
  } catch (e) {
    return fail(e);
  }
}

/**
 * Helper: release a percentage of seats per tier in every committee.
 * Prefers portfolios not released in any earlier wave and with free seats, in sort order.
 * Adds to the current release; never removes.
 */
export async function releaseByPercent(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const waveId = String(fd.get("wave_id"));
    const pct: Record<Tier, number> = {
      key: Number(fd.get("pct_key") ?? 0),
      standard: Number(fd.get("pct_standard") ?? 0),
      general: Number(fd.get("pct_general") ?? 0),
    };
    for (const v of Object.values(pct)) if (!(v >= 0 && v <= 100)) throw new Error("Percentages must be between 0 and 100.");

    const [portfolios, wp, taken] = await Promise.all([loadPortfolios(true), allWavePortfolios(), takenSeats()]);
    const inThisWave = new Set(wp.filter((r) => r.wave_id === waveId).map((r) => r.portfolio_id));
    const inOtherWave = new Set(wp.filter((r) => r.wave_id !== waveId).map((r) => r.portfolio_id));

    const groups = new Map<string, typeof portfolios>();
    for (const p of portfolios) {
      const k = `${p.committee_id}|${p.tier}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(p);
    }
    const toAdd: string[] = [];
    for (const [k, list] of groups) {
      const tier = k.split("|")[1] as Tier;
      const total = list.reduce((a, p) => a + p.seats, 0);
      const target = Math.ceil((total * pct[tier]) / 100);
      let released = list.filter((p) => inThisWave.has(p.id)).reduce((a, p) => a + Math.max(0, p.seats - (taken.get(p.id) ?? 0)), 0);
      const candidates = list
        .filter((p) => !inThisWave.has(p.id) && p.seats - (taken.get(p.id) ?? 0) > 0)
        .sort((a, b) => Number(inOtherWave.has(a.id)) - Number(inOtherWave.has(b.id)) || a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      for (const p of candidates) {
        if (released >= target) break;
        toAdd.push(p.id);
        released += p.seats - (taken.get(p.id) ?? 0);
      }
    }
    if (toAdd.length) {
      const { error } = await db().from("wave_portfolios").insert(toAdd.map((portfolio_id) => ({ wave_id: waveId, portfolio_id })));
      if (error) throw new Error(error.message);
    }
    await audit(admin.email, "release_by_percent", "wave", waveId, null, { pct, added: toAdd });
    refresh();
    return ok(`Released ${toAdd.length} more portfolio(s).`);
  } catch (e) {
    return fail(e);
  }
}
