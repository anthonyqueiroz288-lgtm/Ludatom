import { eq } from "drizzle-orm";
import { db } from "@/db";
import { uploads } from "@/db/schema";
import { fail, handleApiError } from "@/lib/api";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(400, "Identificador inválido.");
    const [row] = await db.select().from(uploads).where(eq(uploads.id, id)).limit(1);
    if (!row) return fail(404, "Arquivo não encontrado.");
    const body = new Uint8Array(row.data);
    return new Response(body, {
      headers: {
        "Content-Type": row.mimeType,
        "Content-Length": String(row.size),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Content-Disposition": `inline; filename="${row.filename}"`,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
