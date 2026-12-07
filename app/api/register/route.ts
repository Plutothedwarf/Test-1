import { NextResponse, type NextRequest } from "next/server";
import { createRegistration, parseRegForm, UserError } from "@/lib/server/registration";
import { trySendEmailFor } from "@/lib/server/email";
import { siteUrl } from "@/lib/server/settings";

export const runtime = "nodejs";
export const maxDuration = 30;

const fileOrNull = (v: FormDataEntryValue | null) => (v instanceof File && v.size > 0 ? v : null);

export async function POST(req: NextRequest) {
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "The upload was too large or incomplete. Please try again with smaller files." }, { status: 400 });
  }

  // Honeypot: bots fill the hidden field. Reject silently with a success shaped reply.
  if (String(fd.get("website") ?? "").trim() !== "") {
    return NextResponse.json({ ok: true, statusUrl: "", waitlisted: false, amount: 0 });
  }

  try {
    const input = parseRegForm(fd);
    const reg = await createRegistration(input, {
      screenshot: fileOrNull(fd.get("screenshot")),
      certificate: fileOrNull(fd.get("certificate")),
    });
    // Confirmation email with the private status link. A mailer failure never blocks the registration.
    await trySendEmailFor(reg.id, "confirmation");
    return NextResponse.json({
      ok: true,
      statusUrl: `${siteUrl()}/status/${reg.status_token}`,
      waitlisted: reg.status === "waitlisted",
      amount: reg.amount_due,
    });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ ok: false, error: e.message }, { status: 400 });
    console.error("register failed", e);
    return NextResponse.json({ ok: false, error: "Something went wrong on our side. Please try again in a minute." }, { status: 500 });
  }
}
