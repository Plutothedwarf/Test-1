"use client";
import { useMemo, useState } from "react";
import { useActionState } from "react";
import { renderTemplate, PLACEHOLDERS, type TemplateVars } from "@/lib/template";
import { saveTemplate, testSendTemplate } from "@/app/admin/(panel)/emails/actions";

export default function TemplateEditor({
  type,
  label,
  subject: initialSubject,
  body: initialBody,
  sample,
}: {
  type: string;
  label: string;
  subject: string;
  body: string;
  sample: TemplateVars;
}) {
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [preview, setPreview] = useState(false);
  const [saveState, saveAction, saving] = useActionState(saveTemplate, null);
  const [testState, testAction, testing] = useActionState(testSendTemplate, null);
  const html = useMemo(() => renderTemplate(body, sample), [body, sample]);

  return (
    <details className="card">
      <summary className="cursor-pointer font-semibold">{label}</summary>
      <form className="mt-3 space-y-3" action={saveAction}>
        <input type="hidden" name="type" value={type} />
        <div>
          <label className="label">Subject</label>
          <input name="subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div>
          <label className="label">Body (HTML)</label>
          <textarea name="body_html" className="input font-mono text-xs" rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
          <p className="help">Placeholders: {PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary btn-sm" disabled={saving}>{saving ? "Saving..." : "Save"}</button>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setPreview(!preview)}>
            {preview ? "Hide preview" : "Preview"}
          </button>
          <button className="btn-secondary btn-sm" formAction={testAction} disabled={testing}>
            {testing ? "Sending..." : "Test send to me"}
          </button>
        </div>
        {saveState?.message && <p className={`text-sm ${saveState.ok ? "text-green-700" : "text-red-600"}`}>{saveState.message}</p>}
        {testState?.message && <p className={`text-sm ${testState.ok ? "text-green-700" : "text-red-600"}`}>{testState.message}</p>}
        {preview && (
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="mb-2 text-sm"><b>Subject:</b> {renderTemplate(subject, sample, false)}</p>
            <iframe title="Preview" className="h-80 w-full rounded border" sandbox="" srcDoc={`<div style="font-family:Arial,sans-serif;font-size:14px">${html}</div>`} />
          </div>
        )}
      </form>
    </details>
  );
}
