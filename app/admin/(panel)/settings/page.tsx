import { getSettings } from "@/lib/server/settings";
import { SETTINGS_GROUPS, type Settings } from "@/lib/settings-defaults";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { saveSettings, uploadQr } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const s = await getSettings();
  return (
    <div className="max-w-3xl space-y-6">
      <h1>Settings</h1>

      <section className="card space-y-3">
        <h2>UPI QR image</h2>
        {s.upi_qr_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/qr?v=${encodeURIComponent(s.upi_qr_path)}`} alt="Current UPI QR" className="h-48 w-48 rounded border object-contain" />
        ) : (
          <p className="text-sm text-slate-600">No QR uploaded yet. The registration page will ask delegates to contact you.</p>
        )}
        <ActionForm action={uploadQr} className="flex flex-col gap-2 sm:flex-row sm:items-center" resetOnSuccess>
          <input type="file" name="qr" accept="image/png,image/jpeg,image/webp" className="text-sm" required />
          <SubmitButton>Upload QR</SubmitButton>
        </ActionForm>
      </section>

      <ActionForm action={saveSettings} className="space-y-6">
        {SETTINGS_GROUPS.map((g) => (
          <section key={g.title} className="card space-y-4">
            <h2>{g.title}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {g.fields.map((f) => {
                const v = s[f.key as keyof Settings];
                const wide = f.type === "textarea" || f.type === "list";
                return (
                  <div key={f.key} className={wide ? "sm:col-span-2" : ""}>
                    {f.type === "boolean" ? (
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <input type="checkbox" name={f.key} defaultChecked={Boolean(v)} /> {f.label}
                      </label>
                    ) : (
                      <>
                        <label className="label" htmlFor={f.key}>{f.label}</label>
                        {f.type === "textarea" ? (
                          <textarea id={f.key} name={f.key} className="input" rows={3} defaultValue={String(v ?? "")} />
                        ) : f.type === "list" ? (
                          <textarea id={f.key} name={f.key} className="input" rows={5} defaultValue={(v as string[]).join("\n")} />
                        ) : (
                          <input
                            id={f.key}
                            name={f.key}
                            className="input"
                            type={f.type === "number" ? "number" : "text"}
                            step={f.step ?? (f.type === "number" ? "1" : undefined)}
                            min={f.type === "number" ? 0 : undefined}
                            defaultValue={String(v ?? "")}
                          />
                        )}
                      </>
                    )}
                    {f.help && <p className="help">{f.help}</p>}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        <div className="sticky bottom-0 -mx-4 border-t border-slate-200 bg-slate-50/95 px-4 py-3 sm:mx-0 sm:rounded-lg">
          <SubmitButton>Save settings</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
