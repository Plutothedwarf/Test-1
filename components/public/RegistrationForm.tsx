"use client";
import { useEffect, useMemo, useState } from "react";
import { compressImage } from "@/lib/compress";

export type FormCommittee = {
  id: string;
  name: string;
  agenda: string;
  portfolios: { id: string; name: string; tier: string | null }[];
};

type Props = {
  committees: FormCommittee[];
  team: { code: string; name: string }[];
  colleges: string[];
  feeSomaiya: number;
  feeOutside: number;
  hasQr: boolean;
  upiId: string;
  labels: { committee: string; portfolio: string };
  maxCertMb: number;
  waitlistMode: boolean;
  refundPolicy: string;
  contactEmail: string;
};

const OTHER = "__other__";
const REF_KEY = "syp_ref";
const TIER_NAMES: Record<string, string> = { key: "Key", standard: "Standard", general: "General" };

export default function RegistrationForm(props: Props) {
  const { committees, labels } = props;
  const C = labels.committee;
  const P = labels.portfolio;
  const needed = Math.min(4, committees.length);

  const [refCode, setRefCode] = useState<string | null>(null);
  const [collegeChoice, setCollegeChoice] = useState("");
  const [firstTimer, setFirstTimer] = useState<"yes" | "no" | "">("");
  const [prefs, setPrefs] = useState<{ committee: string; portfolio: string }[]>(
    Array.from({ length: needed }, () => ({ committee: "", portfolio: "" })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { statusUrl: string; waitlisted: boolean; amount: number }>(null);

  // Referral: ?ref=CODE wins and is remembered across navigation.
  useEffect(() => {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("ref");
    if (fromUrl) {
      const code = fromUrl.trim().toUpperCase().slice(0, 20);
      localStorage.setItem(REF_KEY, code);
      setRefCode(code);
    } else {
      setRefCode(localStorage.getItem(REF_KEY));
    }
  }, []);

  const isSomaiya = collegeChoice !== "" && collegeChoice !== OTHER;
  const fee = collegeChoice === "" ? null : isSomaiya ? props.feeSomaiya : props.feeOutside;
  const refMember = props.team.find((t) => t.code === refCode);

  const chosenCommittees = useMemo(() => new Set(prefs.map((p) => p.committee).filter(Boolean)), [prefs]);

  function setPref(i: number, patch: Partial<{ committee: string; portfolio: string }>) {
    setPrefs((cur) => cur.map((p, j) => (j === i ? { ...p, ...patch, ...(patch.committee !== undefined ? { portfolio: "" } : {}) } : p)));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const fd = new FormData(form);

    // Client side checks (the server checks everything again).
    if (prefs.some((p) => !p.committee)) return setError(`Please rank ${needed} different ${C.toLowerCase()}s.`);
    if (new Set(prefs.map((p) => p.committee)).size !== prefs.length) return setError(`Each preference must be a different ${C.toLowerCase()}.`);
    const txn = String(fd.get("transaction_id") ?? "").trim();
    if (!/^\d{12}$/.test(txn)) return setError("The UPI transaction ID must be exactly 12 digits.");

    const shot = fd.get("screenshot");
    if (!(shot instanceof File) || shot.size === 0) return setError("Please upload your payment screenshot.");
    const cert = fd.get("certificate");

    setBusy(true);
    try {
      const shotSmall = await compressImage(shot);
      if (shotSmall.size > 4 * 1024 * 1024) throw new Error("The screenshot is too large. Please upload a smaller image.");
      fd.set("screenshot", shotSmall);

      if (cert instanceof File && cert.size > 0) {
        const okType = ["image/jpeg", "image/png", "application/pdf"].includes(cert.type);
        if (!okType) throw new Error("Certificate must be a JPG, PNG or PDF.");
        const certSmall = cert.type === "application/pdf" ? cert : await compressImage(cert);
        if (certSmall.size > props.maxCertMb * 1024 * 1024) throw new Error(`Certificate must be under ${props.maxCertMb} MB.`);
        fd.set("certificate", certSmall);
      } else {
        fd.delete("certificate");
      }

      fd.set("college", isSomaiya ? collegeChoice : String(fd.get("college_other") ?? "").trim());
      fd.delete("college_other");
      prefs.forEach((p, i) => {
        fd.set(`pref_${i + 1}_committee`, p.committee);
        fd.set(`pref_${i + 1}_portfolio`, p.portfolio);
      });
      if (refCode) fd.set("referral_code", refCode);

      const res = await fetch("/api/register", { method: "POST", body: fd });
      const json = await res.json().catch(() => ({ ok: false, error: "Unexpected server response. Please try again." }));
      if (!json.ok) throw new Error(json.error || "Registration failed. Please try again.");
      setDone({ statusUrl: json.statusUrl, waitlisted: json.waitlisted, amount: json.amount });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-2xl text-green-700">✓</div>
        <h2>{done.waitlisted ? "You are on the waitlist" : "Registration received"}</h2>
        <p className="text-sm text-slate-700">
          {done.waitlisted
            ? "We have reached our registration limit, so you have been added to the waitlist. We will email you if a seat opens up."
            : `Thank you. We will verify your payment of Rs ${done.amount} and email you. Allocations are released by email later.`}
        </p>
        {done.statusUrl && (
          <div className="rounded-lg bg-slate-50 p-3 text-left text-sm">
            <p className="font-medium">Your private status page</p>
            <a href={done.statusUrl} className="break-all">{done.statusUrl}</a>
            <p className="help">We have emailed you this link too. Keep it private.</p>
          </div>
        )}
      </div>
    );
  }

  if (committees.length === 0) {
    return (
      <div className="card text-center text-sm text-slate-600">
        No {P.toLowerCase()}s have been released yet. Please check back soon.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate={false}>
      {props.waitlistMode && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Registrations have reached the limit. New registrations join the waitlist.
        </div>
      )}

      {/* Honeypot: hidden from people, bots fill it in. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <section className="card space-y-4">
        <h2>1. Your details</h2>
        <div>
          <label className="label" htmlFor="name">Full name</label>
          <input id="name" name="name" className="input" required maxLength={120} autoComplete="name" />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" name="email" type="email" className="input" required maxLength={200} autoComplete="email" />
        </div>
        <div>
          <label className="label" htmlFor="phone">Phone (WhatsApp)</label>
          <input id="phone" name="phone" type="tel" inputMode="tel" className="input" required pattern="[+0-9 \-]{10,16}" autoComplete="tel" />
        </div>
        <div>
          <label className="label" htmlFor="college_choice">College</label>
          <select id="college_choice" className="input" required value={collegeChoice} onChange={(e) => setCollegeChoice(e.target.value)}>
            <option value="" disabled>Select your college</option>
            {props.colleges.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
            <option value={OTHER}>Other</option>
          </select>
        </div>
        {collegeChoice === OTHER && (
          <div>
            <label className="label" htmlFor="college_other">College name</label>
            <input id="college_other" name="college_other" className="input" required maxLength={200} />
          </div>
        )}
      </section>

      <section className="card space-y-4">
        <h2>2. Experience</h2>
        <fieldset>
          <legend className="label">Is this your first MUN or Youth Parliament?</legend>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="first_timer" value="yes" required checked={firstTimer === "yes"} onChange={() => setFirstTimer("yes")} /> Yes
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="first_timer" value="no" checked={firstTimer === "no"} onChange={() => setFirstTimer("no")} /> No
            </label>
          </div>
        </fieldset>
        {firstTimer === "no" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="past_events_count">MUNs or YPs done</label>
                <input id="past_events_count" name="past_events_count" type="number" inputMode="numeric" min={1} max={200} className="input" required />
              </div>
              <div>
                <label className="label" htmlFor="awards_count">Awards won</label>
                <input id="awards_count" name="awards_count" type="number" inputMode="numeric" min={0} max={200} defaultValue={0} className="input" required />
              </div>
            </div>
            <fieldset>
              <legend className="label">Have you held a chair, EB, or organiser role?</legend>
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="radio" name="held_chair_role" value="yes" required /> Yes</label>
                <label className="flex items-center gap-2"><input type="radio" name="held_chair_role" value="no" /> No</label>
              </div>
            </fieldset>
            <div>
              <label className="label" htmlFor="experience_text">Tell us about your experience</label>
              <textarea id="experience_text" name="experience_text" className="input" rows={3} maxLength={2000} />
            </div>
          </>
        )}
      </section>

      <section className="card space-y-4">
        <h2>3. Preferences</h2>
        <p className="text-sm text-slate-600">
          Rank {needed} different {C.toLowerCase()}s. Under each, pick a {P.toLowerCase()} or choose Any.
        </p>
        {prefs.map((p, i) => {
          const committee = committees.find((c) => c.id === p.committee);
          return (
            <div key={i} className="space-y-2 rounded-lg bg-slate-50 p-3">
              <label className="label" htmlFor={`pc${i}`}>Preference {i + 1}: {C}</label>
              <select id={`pc${i}`} className="input" required value={p.committee} onChange={(e) => setPref(i, { committee: e.target.value })}>
                <option value="" disabled>Select a {C.toLowerCase()}</option>
                {committees.map((c) => (
                  <option key={c.id} value={c.id} disabled={chosenCommittees.has(c.id) && c.id !== p.committee}>
                    {c.name}
                  </option>
                ))}
              </select>
              {committee?.agenda && <p className="help">Agenda: {committee.agenda}</p>}
              {committee && (
                <>
                  <label className="label" htmlFor={`pp${i}`}>{P}</label>
                  <select id={`pp${i}`} className="input" value={p.portfolio} onChange={(e) => setPref(i, { portfolio: e.target.value })}>
                    <option value="">Any {P.toLowerCase()}</option>
                    {committee.portfolios.map((pp) => (
                      <option key={pp.id} value={pp.id}>
                        {pp.name}
                        {pp.tier ? ` (${TIER_NAMES[pp.tier] ?? pp.tier})` : ""}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          );
        })}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="accepts_fourth_preference" required className="mt-1" />
          <span>I understand I may be allotted my {needed === 4 ? "4th" : "last"} preference.</span>
        </label>
      </section>

      <section className="card space-y-3">
        <h2>4. Certificate (optional)</h2>
        <p className="text-sm text-slate-600">
          Won an award or held a notable role? Upload your certificate or a photo from the award. Verified uploads improve your
          chance at in-demand portfolios. Uploading is optional and your registration is complete without it.
        </p>
        <input type="file" name="certificate" accept="image/jpeg,image/png,application/pdf" className="block w-full text-sm" />
        <p className="help">JPG, PNG or PDF, up to {props.maxCertMb} MB.</p>
      </section>

      <section className="card space-y-4">
        <h2>5. Payment</h2>
        <div className="rounded-lg bg-brand-50 p-3 text-center">
          <p className="text-sm text-slate-700">Registration fee</p>
          <p className="text-2xl font-bold text-brand-700">
            {fee === null ? "Select your college first" : `Rs ${fee}`}
          </p>
          {fee !== null && <p className="text-xs text-slate-600">{isSomaiya ? "Somaiya student fee" : "Outside college fee"}</p>}
        </div>
        {props.hasQr ? (
          <div className="text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/api/qr" alt="UPI QR code" className="mx-auto h-56 w-56 rounded-lg border bg-white object-contain p-2" />
            {props.upiId && <p className="mt-1 text-sm">UPI ID: <b className="select-all">{props.upiId}</b></p>}
          </div>
        ) : (
          <p className="text-sm text-amber-700">Payment QR is not available yet. Please contact the organisers.</p>
        )}
        <div>
          <label className="label" htmlFor="transaction_id">UPI transaction ID (12 digits)</label>
          <input
            id="transaction_id"
            name="transaction_id"
            className="input tracking-widest"
            inputMode="numeric"
            pattern="\d{12}"
            maxLength={12}
            minLength={12}
            required
            placeholder="123456789012"
          />
          <p className="help">Find it in your UPI app under the payment details (also called UTR or reference number).</p>
        </div>
        <div>
          <label className="label" htmlFor="screenshot">Payment screenshot</label>
          <input id="screenshot" type="file" name="screenshot" accept="image/*" required className="block w-full text-sm" />
        </div>
        {props.refundPolicy && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><b>Refund policy:</b> {props.refundPolicy}</p>}
      </section>

      <section className="card space-y-4">
        <h2>6. Almost done</h2>
        {refMember ? (
          <p className="text-sm text-slate-600">Referred by <b>{refMember.name}</b>.</p>
        ) : (
          props.team.length > 0 && (
            <div>
              <label className="label" htmlFor="referred_by_dropdown">Who told you about us? (optional)</label>
              <select id="referred_by_dropdown" name="referred_by_dropdown" className="input" defaultValue="">
                <option value="">Prefer not to say</option>
                {props.team.map((t) => (
                  <option key={t.code} value={t.code}>{t.name}</option>
                ))}
              </select>
            </div>
          )
        )}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="consent" required className="mt-1" />
          <span>
            I agree that the Somaiya Debating Society may store my contact details to run this event and contact me about it.
          </span>
        </label>
      </section>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      <button className="btn-primary w-full py-3 text-base" disabled={busy}>
        {busy ? "Submitting..." : props.waitlistMode ? "Join the waitlist" : "Submit registration"}
      </button>
      {props.contactEmail && (
        <p className="text-center text-xs text-slate-500">
          Questions? Write to <a href={`mailto:${props.contactEmail}`}>{props.contactEmail}</a>
        </p>
      )}
    </form>
  );
}
