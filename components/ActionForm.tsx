"use client";
import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/lib/action-result";

type Action = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

export function SubmitButton({
  children,
  className = "btn-primary",
  pendingText = "Working...",
  name,
  value,
}: {
  children: React.ReactNode;
  className?: string;
  pendingText?: string;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending} name={name} value={value}>
      {pending ? pendingText : children}
    </button>
  );
}

/**
 * A form bound to a server action that shows the returned message.
 * Pass `confirm` to ask before submitting. Pass `resetOnSuccess` to clear inputs.
 */
export function ActionForm({
  action,
  children,
  className,
  confirm,
  resetOnSuccess,
  inlineMessage = true,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  confirm?: string;
  resetOnSuccess?: boolean;
  inlineMessage?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      {inlineMessage && state?.message && (
        <p className={`mt-2 text-sm ${state.ok ? "text-green-700" : "text-red-600"}`} role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}
