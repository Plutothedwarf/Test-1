"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { db, BUCKET } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";
import { SETTINGS_GROUPS, type Settings } from "@/lib/settings-defaults";
import { ok, fail, type ActionResult } from "@/lib/action-result";

export async function saveSettings(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const before = await getSettings();
    const changes: { key: string; value: unknown }[] = [];
    for (const g of SETTINGS_GROUPS) {
      for (const f of g.fields) {
        let value: unknown;
        const raw = fd.get(f.key);
        if (f.type === "boolean") value = raw === "on";
        else if (f.type === "number") {
          const n = Number(raw);
          if (raw === null || raw === "" || !Number.isFinite(n)) throw new Error(`${f.label} must be a number.`);
          if (n < 0) throw new Error(`${f.label} cannot be negative.`);
          value = n;
        } else if (f.type === "list") {
          value = String(raw ?? "")
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean);
        } else value = String(raw ?? "").trim();
        if (JSON.stringify(value) !== JSON.stringify(before[f.key as keyof Settings])) {
          changes.push({ key: f.key, value });
        }
      }
    }
    if (!changes.length) return ok("No changes.");
    const { error } = await db()
      .from("settings")
      .upsert(changes.map((c) => ({ key: c.key, value: c.value, updated_at: new Date().toISOString() })));
    if (error) throw new Error(error.message);
    const beforeObj = Object.fromEntries(changes.map((c) => [c.key, before[c.key as keyof Settings]]));
    const afterObj = Object.fromEntries(changes.map((c) => [c.key, c.value]));
    await audit(admin.email, "update", "settings", null, beforeObj, afterObj);
    revalidatePath("/admin", "layout");
    revalidatePath("/");
    return ok(`Saved ${changes.length} setting${changes.length === 1 ? "" : "s"}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function uploadQr(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const file = fd.get("qr");
    if (!(file instanceof File) || file.size === 0) throw new Error("Choose an image.");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Use a PNG, JPG or WEBP image.");
    if (file.size > 3 * 1024 * 1024) throw new Error("Image must be under 3 MB.");
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `settings/upi-qr-${Date.now()}.${ext}`;
    const up = await db().storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: true });
    if (up.error) throw new Error(up.error.message);
    const before = (await getSettings()).upi_qr_path;
    const { error } = await db().from("settings").upsert({ key: "upi_qr_path", value: path, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    if (before) await db().storage.from(BUCKET).remove([before]);
    await audit(admin.email, "upload_qr", "settings", "upi_qr_path", { path: before }, { path });
    revalidatePath("/admin/settings");
    revalidatePath("/");
    return ok("QR image uploaded.");
  } catch (e) {
    return fail(e);
  }
}
