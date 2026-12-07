import { db } from "@/lib/server/supabase";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Entry = { id: number; admin_email: string; action: string; entity: string; entity_id: string | null; before: unknown; after: unknown; created_at: string };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ entity?: string; who?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const size = 100;
  let q = db().from("audit_log").select("*").order("created_at", { ascending: false }).range(page * size, page * size + size - 1);
  if (sp.entity) q = q.eq("entity", sp.entity);
  if (sp.who) q = q.ilike("admin_email", `%${sp.who.replace(/[%_]/g, "")}%`);
  const { data } = await q;
  const rows = (data ?? []) as Entry[];
  const link = (p: number) => `?${new URLSearchParams({ ...(sp.entity ? { entity: sp.entity } : {}), ...(sp.who ? { who: sp.who } : {}), page: String(p) })}`;

  return (
    <div className="max-w-6xl space-y-4">
      <h1>Audit log</h1>
      <form method="get" className="card flex flex-wrap gap-2">
        <input name="who" defaultValue={sp.who} placeholder="Admin email" className="input max-w-xs" />
        <select name="entity" defaultValue={sp.entity ?? ""} className="input max-w-xs">
          <option value="">All entities</option>
          {["settings", "committee", "portfolio", "portfolios", "wave", "registration", "registrations", "team_member", "allocation_run", "allocation", "email_template", "email", "mailer", "sheet", "export"].map((e) => (
            <option key={e} value={e}>{e}</option>
          ))}
        </select>
        <button className="btn-primary btn-sm">Filter</button>
      </form>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>Action</th>
              <th>Entity</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-xs">{fmtDate(r.created_at)}</td>
                <td className="text-xs">{r.admin_email}</td>
                <td>{r.action}</td>
                <td className="text-xs">
                  {r.entity}
                  {r.entity_id && <div className="font-mono text-slate-400">{r.entity_id.slice(0, 12)}</div>}
                </td>
                <td>
                  {(r.before !== null || r.after !== null) && (
                    <details>
                      <summary className="cursor-pointer text-xs text-brand-600">Details</summary>
                      <div className="mt-1 grid gap-2 md:grid-cols-2">
                        <pre className="max-h-64 max-w-md overflow-auto rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(r.before, null, 1)}</pre>
                        <pre className="max-h-64 max-w-md overflow-auto rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(r.after, null, 1)}</pre>
                      </div>
                    </details>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="text-slate-500">No entries.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2">
        {page > 0 && <a className="btn-secondary btn-sm no-underline" href={link(page - 1)}>Newer</a>}
        {rows.length === size && <a className="btn-secondary btn-sm no-underline" href={link(page + 1)}>Older</a>}
      </div>
    </div>
  );
}
