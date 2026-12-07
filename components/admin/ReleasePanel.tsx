"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { releaseRun } from "@/app/admin/(panel)/emails/actions";
import { useBatchLoop } from "./BatchSender";

export default function ReleasePanel({ runId, placed, released, needsResend }: { runId: string; placed: number; released: number; needsResend: number }) {
  const router = useRouter();
  const { busy, log, run } = useBatchLoop();
  const [msg, setMsg] = useState("");
  const unreleased = placed - released;

  async function release() {
    if (!window.confirm(`Release ${unreleased} allocation(s)? Delegates will see them on their status page and receive the allocation email in throttled batches.`)) return;
    const r = await releaseRun(runId);
    setMsg(r.message);
    if (!r.ok) return;
    router.refresh();
    await run("allocation", "pending");
  }

  return (
    <section className="card space-y-3">
      <h2>Release to delegates</h2>
      <p className="text-sm text-slate-600">
        {released} of {placed} placed delegates released. Releasing shows the allocation on the status page and sends the allocation email. Test rows never get emails.
      </p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={release} disabled={busy || unreleased === 0}>
          {busy ? "Working..." : `Release allocations (${unreleased})`}
        </button>
        <button className="btn-secondary" onClick={() => run("allocation", "pending")} disabled={busy || released === 0}>
          Send pending allocation emails
        </button>
        <button
          className="btn-secondary"
          disabled={busy || needsResend === 0}
          onClick={() => {
            if (window.confirm(`Send corrected allocation emails to ${needsResend} changed delegate(s) only?`)) run("allocation", "resend");
          }}
        >
          Send corrected emails ({needsResend})
        </button>
      </div>
      {(msg || log) && <p className="text-sm text-slate-700">{msg} {log}</p>}
    </section>
  );
}
