import { sql } from "drizzle-orm";
import { db } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", service: "ludatom", database: "up", time: new Date().toISOString() });
  } catch (error) {
    console.error("[ludatom] healthcheck failed", error);
    return Response.json({ status: "degraded", service: "ludatom", database: "down" }, { status: 503 });
  }
}
