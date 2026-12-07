import "server-only";
import { db } from "./supabase";
import { DEFAULT_SETTINGS, type Settings } from "../settings-defaults";

export async function getSettings(): Promise<Settings> {
  const { data, error } = await db().from("settings").select("key,value");
  if (error) throw new Error(error.message);
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of data ?? []) out[row.key] = row.value;
  // Coerce numbers that may have been saved as strings.
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    if (typeof def === "number") out[k] = Number(out[k] ?? def);
    if (typeof def === "boolean") out[k] = out[k] === true || out[k] === "true";
    if (Array.isArray(def) && !Array.isArray(out[k])) out[k] = def;
  }
  return out as Settings;
}

export function siteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "") ||
    "http://localhost:3000";
  return raw.replace(/\/$/, "");
}
