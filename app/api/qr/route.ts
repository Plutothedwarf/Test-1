import { NextResponse } from "next/server";
import { db, BUCKET } from "@/lib/server/supabase";
import { getSettings } from "@/lib/server/settings";

// Streams the UPI QR image from the private bucket so the public page never needs a signed URL.
export async function GET() {
  const s = await getSettings();
  if (!s.upi_qr_path) return new NextResponse("No QR set", { status: 404 });
  const { data, error } = await db().storage.from(BUCKET).download(s.upi_qr_path);
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(data, {
    headers: {
      "Content-Type": data.type || "image/png",
      "Cache-Control": "public, max-age=300",
    },
  });
}
