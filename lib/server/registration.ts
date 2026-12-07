import "server-only";
import { db, BUCKET } from "./supabase";
import { getSettings } from "./settings";
import { openWave, releasedPortfolioIds, loadCommittees, loadPortfolios, placeHoldingCount, loadTeam } from "./data";
import type { Settings } from "../settings-defaults";

export type RegInput = {
  name: string;
  email: string;
  phone: string;
  college: string;
  first_timer: boolean;
  past_events_count: number;
  awards_count: number;
  held_chair_role: boolean;
  experience_text: string;
  accepts_fourth_preference: boolean;
  transaction_id: string | null;
  referral_code: string | null;
  referred_by_dropdown: string | null;
  consent: boolean;
  prefs: { committee_id: string; portfolio_id: string | null }[];
};

export class UserError extends Error {}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isSomaiyaCollege(s: Settings, college: string) {
  return s.somaiya_colleges.some((c) => c.toLowerCase() === college.trim().toLowerCase());
}

export function feeFor(s: Settings, isSomaiya: boolean) {
  return isSomaiya ? s.fee_somaiya : s.fee_outside;
}

const toInt = (v: FormDataEntryValue | null, max = 200) => {
  const n = Math.floor(Number(v ?? 0));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
};

/** Parse the public form or the admin manual add form into a RegInput. */
export function parseRegForm(fd: FormData): RegInput {
  const first = String(fd.get("first_timer") ?? "") === "yes";
  const prefs: RegInput["prefs"] = [];
  for (let i = 1; i <= 4; i++) {
    const c = String(fd.get(`pref_${i}_committee`) ?? "").trim();
    const p = String(fd.get(`pref_${i}_portfolio`) ?? "").trim();
    if (c) prefs.push({ committee_id: c, portfolio_id: p || null });
  }
  const txn = String(fd.get("transaction_id") ?? "").replace(/\s/g, "");
  return {
    name: String(fd.get("name") ?? "").trim().slice(0, 120),
    email: String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 200),
    phone: String(fd.get("phone") ?? "").trim().slice(0, 20),
    college: String(fd.get("college") ?? "").trim().slice(0, 200),
    first_timer: first,
    past_events_count: first ? 0 : toInt(fd.get("past_events_count")),
    awards_count: first ? 0 : toInt(fd.get("awards_count")),
    held_chair_role: !first && String(fd.get("held_chair_role") ?? "") === "yes",
    experience_text: first ? "" : String(fd.get("experience_text") ?? "").trim().slice(0, 2000),
    accepts_fourth_preference: fd.get("accepts_fourth_preference") === "on" || fd.get("accepts_fourth_preference") === "true",
    transaction_id: txn || null,
    referral_code: String(fd.get("referral_code") ?? "").trim().toUpperCase().slice(0, 20) || null,
    referred_by_dropdown: String(fd.get("referred_by_dropdown") ?? "").trim().toUpperCase().slice(0, 20) || null,
    consent: fd.get("consent") === "on" || fd.get("consent") === "true",
    prefs,
  };
}

function extFor(type: string) {
  return type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
}

/**
 * Validates and stores a registration with preferences and uploads.
 * `admin` mode relaxes the screenshot, transaction and consent requirements and allows any wave.
 */
export async function createRegistration(
  input: RegInput,
  files: { screenshot: File | null; certificate: File | null },
  opts: { admin?: boolean; waveId?: string | null; status?: string } = {},
): Promise<{ id: string; status_token: string; status: string; amount_due: number }> {
  const s = await getSettings();

  // Wave
  let waveId: string | null = opts.waveId ?? null;
  if (!opts.admin) {
    const wave = await openWave();
    if (!wave) throw new UserError("Registration is closed right now.");
    waveId = wave.id;
  }
  if (!waveId) {
    const wave = await openWave();
    waveId = wave?.id ?? null;
  }

  // Fields
  if (input.name.length < 2) throw new UserError("Please enter your full name.");
  if (!EMAIL_RE.test(input.email)) throw new UserError("Please enter a valid email address.");
  if (!/^\+?[0-9 \-]{10,16}$/.test(input.phone)) throw new UserError("Please enter a valid phone number.");
  if (!input.college) throw new UserError("Please choose your college.");
  if (!opts.admin) {
    if (!input.consent) throw new UserError("Please agree to the consent statement.");
    if (!input.accepts_fourth_preference) throw new UserError("Please confirm you understand you may get your last preference.");
    if (!input.transaction_id) throw new UserError("Please enter your 12 digit UPI transaction ID.");
    if (!files.screenshot) throw new UserError("Please upload your payment screenshot.");
  }
  if (input.transaction_id && !/^\d{12}$/.test(input.transaction_id)) throw new UserError("The UPI transaction ID must be exactly 12 digits.");

  // Preferences: distinct committees, released portfolios only.
  const [committees, portfolios, released] = await Promise.all([
    loadCommittees(true),
    loadPortfolios(true),
    waveId ? releasedPortfolioIds(waveId) : Promise.resolve(new Set<string>()),
  ]);
  const eligibleCommittees = new Set(
    committees.filter((c) => portfolios.some((p) => p.committee_id === c.id && (opts.admin || released.has(p.id)))).map((c) => c.id),
  );
  const needed = Math.min(4, eligibleCommittees.size);
  if (input.prefs.length !== needed) throw new UserError(`Please rank ${needed} different ${s.label_committee.toLowerCase()}s.`);
  if (new Set(input.prefs.map((p) => p.committee_id)).size !== input.prefs.length) {
    throw new UserError(`Each preference must be a different ${s.label_committee.toLowerCase()}.`);
  }
  for (const p of input.prefs) {
    if (!eligibleCommittees.has(p.committee_id)) throw new UserError(`One of the chosen ${s.label_committee.toLowerCase()}s is not available.`);
    if (p.portfolio_id) {
      const port = portfolios.find((x) => x.id === p.portfolio_id);
      if (!port || port.committee_id !== p.committee_id || (!opts.admin && !released.has(port.id))) {
        throw new UserError(`One of the chosen ${s.label_portfolio.toLowerCase()}s is not available. Please pick again.`);
      }
    }
  }

  // Files
  const maxCert = s.max_certificate_mb * 1024 * 1024;
  if (files.screenshot) {
    if (!files.screenshot.type.startsWith("image/")) throw new UserError("The payment screenshot must be an image.");
    if (files.screenshot.size > 5 * 1024 * 1024) throw new UserError("The payment screenshot is too large.");
  }
  if (files.certificate) {
    if (!["image/jpeg", "image/png", "application/pdf"].includes(files.certificate.type)) throw new UserError("Certificate must be a JPG, PNG or PDF.");
    if (files.certificate.size > maxCert) throw new UserError(`Certificate must be under ${s.max_certificate_mb} MB.`);
  }

  // Duplicate email
  const { data: dup } = await db().from("registrations").select("id").eq("email", input.email).maybeSingle();
  if (dup) throw new UserError("This email is already registered. Check your inbox for your status link, or write to us if you need help.");

  // Flags
  const flags: string[] = [];
  if (input.transaction_id) {
    const { count } = await db().from("registrations").select("id", { count: "exact", head: true }).eq("transaction_id", input.transaction_id);
    if ((count ?? 0) > 0) {
      flags.push("duplicate_txn");
      // Flag the earlier rows too so the admin sees both sides.
      const { data: others } = await db().from("registrations").select("id, flags").eq("transaction_id", input.transaction_id);
      for (const o of others ?? []) {
        if (!o.flags.includes("duplicate_txn")) await db().from("registrations").update({ flags: [...o.flags, "duplicate_txn"] }).eq("id", o.id);
      }
    }
  }
  const isSomaiya = isSomaiyaCollege(s, input.college);
  if (isSomaiya && !input.email.endsWith("somaiya.edu")) flags.push("somaiya_email_mismatch");

  // Referral: a valid link code wins over the dropdown.
  const team = await loadTeam();
  const valid = (code: string | null) => (code && team.some((t) => t.referral_code === code) ? code : null);
  const linkCode = valid(input.referral_code);
  const dropCode = valid(input.referred_by_dropdown);

  // Waitlist when the cap is reached.
  let status = opts.status ?? "registered";
  if (!opts.status) {
    const held = await placeHoldingCount();
    if (held >= s.registration_cap) status = "waitlisted";
  }

  const id = crypto.randomUUID();
  const uploaded: string[] = [];
  try {
    let screenshot_path: string | null = null;
    let certificate_path: string | null = null;
    if (files.screenshot) {
      screenshot_path = `screenshots/${id}.${extFor(files.screenshot.type)}`;
      const up = await db().storage.from(BUCKET).upload(screenshot_path, files.screenshot, { contentType: files.screenshot.type });
      if (up.error) throw new Error(up.error.message);
      uploaded.push(screenshot_path);
    }
    if (files.certificate) {
      certificate_path = `certificates/${id}.${extFor(files.certificate.type)}`;
      const up = await db().storage.from(BUCKET).upload(certificate_path, files.certificate, { contentType: files.certificate.type });
      if (up.error) throw new Error(up.error.message);
      uploaded.push(certificate_path);
    }

    const row = {
      id,
      wave_id: waveId,
      name: input.name,
      email: input.email,
      phone: input.phone,
      college: input.college,
      is_somaiya: isSomaiya,
      first_timer: input.first_timer,
      past_events_count: input.past_events_count,
      awards_count: input.awards_count,
      held_chair_role: input.held_chair_role,
      experience_text: input.experience_text,
      accepts_fourth_preference: input.accepts_fourth_preference,
      certificate_path,
      certificate_status: certificate_path ? "pending" : "none",
      transaction_id: input.transaction_id,
      screenshot_path,
      amount_due: feeFor(s, isSomaiya),
      referral_code: linkCode ?? dropCode,
      referred_by_dropdown: dropCode,
      status,
      consent: input.consent,
      flags,
      was_waitlisted: status === "waitlisted",
    };
    const { data, error } = await db().from("registrations").insert(row).select("id, status_token, status, amount_due").single();
    if (error) {
      if (error.code === "23505") throw new UserError("This email is already registered. Check your inbox for your status link.");
      throw new Error(error.message);
    }
    const prefRows = input.prefs.map((p, i) => ({ registration_id: id, rank: i + 1, committee_id: p.committee_id, portfolio_id: p.portfolio_id }));
    const { error: pErr } = await db().from("preferences").insert(prefRows);
    if (pErr) {
      await db().from("registrations").delete().eq("id", id);
      throw new Error(pErr.message);
    }
    return data;
  } catch (e) {
    if (uploaded.length) await db().storage.from(BUCKET).remove(uploaded);
    throw e;
  }
}
