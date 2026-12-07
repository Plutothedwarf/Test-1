"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { sendBatch } from "@/app/admin/(panel)/emails/actions";
import type { EmailType } from "@/lib/template";

/** Repeats throttled batches until nothing is left, showing progress. */
export function useBatchLoop() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string>("");

  async function run(type: EmailType, mode: "pending" | "resend") {
    setBusy(true);
    let total = 0,
      failed = 0;
    try {
      for (let guard = 0; guard < 200; guard++) {
        const r = await sendBatch(type, mode);
        if (!r.ok) {
          setLog(`Stopped: ${r.error}. Sent ${total} so far.`);
          return;
        }
        total += r.sent;
        failed += r.failed;
        setLog(`Sent ${total}, failed ${failed}, remaining ${r.remaining}${r.quota !== null ? `, quota left ${r.quota}` : ""}.`);
        if (r.remaining === 0 || r.sent === 0) break;
      }
      setLog((l) => `${l} Done.`);
    } finally {
      setBusy(false);
      router.refresh();
    }
  }
  return { busy, log, run };
}

export default function BatchSender({
  type,
  mode = "pending",
  count,
  label,
  confirmText,
}: {
  type: EmailType;
  mode?: "pending" | "resend";
  count: number;
  label: string;
  confirmText?: string;
}) {
  const { busy, log, run } = useBatchLoop();
  return (
    <div className="space-y-1">
      <button
        className="btn-secondary btn-sm"
        disabled={busy || count === 0}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          run(type, mode);
        }}
      >
        {busy ? "Sending..." : `${label} (${count})`}
      </button>
      {log && <p className="text-xs text-slate-600">{log}</p>}
    </div>
  );
}
