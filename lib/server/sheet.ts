import "server-only";
import { callMailer } from "./mailer";
import { sheetTabs } from "./exports";

export async function syncSheetNow(): Promise<{ ok: boolean; url?: string; error?: string; rows?: number }> {
  const tabs = await sheetTabs();
  const res = await callMailer("sync_sheet", { tabs });
  return { ok: res.ok, url: res.url as string | undefined, error: res.error, rows: tabs[0].rows.length };
}
