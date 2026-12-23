import { headers } from "next/headers";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";

export interface AuditInput {
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
}

/** Append-only audit trail for security-relevant and administrative actions. */
export async function logAudit({ actorId = null, action, targetType, targetId, metadata = {} }: AuditInput): Promise<void> {
  try {
    let ip: string | null = null;
    try {
      const headerList = await headers();
      ip = headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    } catch {
      ip = null;
    }
    await db.insert(auditLogs).values({ actorId, action, targetType: targetType ?? null, targetId: targetId ?? null, metadata, ip });
  } catch {
    // Auditing must not break the request path; failures are visible in DB if persistent.
  }
}
