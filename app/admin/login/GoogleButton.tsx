"use client";
import { createBrowserClient } from "@supabase/ssr";
import { useState } from "react";

export default function GoogleButton() {
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=/admin`,
        queryParams: { prompt: "select_account" },
      },
    });
  }
  return (
    <button className="btn-primary w-full" onClick={go} disabled={busy}>
      {busy ? "Redirecting..." : "Sign in with Google"}
    </button>
  );
}
