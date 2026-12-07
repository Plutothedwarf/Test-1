import "server-only";
import { db } from "./supabase";

export async function audit(
  adminEmail: string,
  action: string,
  entity: string,
  entityId: string | null,
  before: unknown = null,
  after: unknown = null,
) {
  const { error } = await db().from("audit_log").insert({
    admin_email: adminEmail,
    action,
    entity,
    entity_id: entityId,
    before: before ?? null,
    after: after ?? null,
  });
  if (error) console.error("audit_log insert failed", error.message);
}
