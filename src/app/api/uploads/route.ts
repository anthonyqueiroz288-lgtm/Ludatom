import { eq } from "drizzle-orm";
import { db } from "@/db";
import { uploads } from "@/db/schema";
import { fail, handleApiError, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { sha256 } from "@/lib/server/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;

const ALLOWED: Record<string, { ext: string; magic: number[][] }> = {
  "image/png": { ext: "png", magic: [[0x89, 0x50, 0x4e, 0x47]] },
  "image/jpeg": { ext: "jpg", magic: [[0xff, 0xd8, 0xff]] },
  "image/webp": { ext: "webp", magic: [[0x52, 0x49, 0x46, 0x46]] },
  "image/gif": { ext: "gif", magic: [[0x47, 0x49, 0x46, 0x38]] },
  "audio/mpeg": { ext: "mp3", magic: [[0x49, 0x44, 0x33], [0xff, 0xfb], [0xff, 0xf3]] },
  "audio/ogg": { ext: "ogg", magic: [[0x4f, 0x67, 0x67, 0x53]] },
  "audio/wav": { ext: "wav", magic: [[0x52, 0x49, 0x46, 0x46]] },
};

function matchesMagic(buffer: Buffer, magic: number[][]): boolean {
  return magic.some((sequence) => sequence.every((byte, index) => buffer[index] === byte));
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`upload:${user.id}`, 40, 10 * 60_000);
    if (!limit.ok) return fail(429, `Limite de envios atingido. Aguarde ${limit.retryAfterSeconds}s.`);

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail(400, "Arquivo ausente.");
    if (file.size === 0) return fail(400, "Arquivo vazio.");
    if (file.size > MAX_BYTES) return fail(413, `Arquivo muito grande (máx. ${Math.round(MAX_BYTES / 1024 / 1024)} MB).`);

    const declared = file.type.toLowerCase();
    const spec = ALLOWED[declared];
    if (!spec) return fail(415, "Tipo de arquivo não permitido. Use PNG, JPEG, WEBP, GIF, MP3, OGG ou WAV.");
    if (declared === "image/svg+xml") return fail(415, "SVG não é aceito por segurança.");

    const data = Buffer.from(await file.arrayBuffer());
    if (!matchesMagic(data, spec.magic)) return fail(415, "Conteúdo do arquivo não corresponde ao tipo declarado.");

    const digest = sha256(data);
    const [existing] = await db
      .select({ id: uploads.id, mimeType: uploads.mimeType })
      .from(uploads)
      .where(eq(uploads.sha256, digest))
      .limit(1);

    if (existing) {
      return ok({ id: existing.id, url: `/api/uploads/${existing.id}`, mimeType: existing.mimeType, size: data.length, deduplicated: true });
    }

    const [row] = await db
      .insert(uploads)
      .values({
        ownerId: user.id,
        filename: `${digest.slice(0, 16)}.${spec.ext}`,
        mimeType: declared,
        size: data.length,
        sha256: digest,
        data,
      })
      .returning();

    await logAudit({ actorId: user.id, action: "upload.create", targetType: "upload", targetId: row.id, metadata: { mime: declared, size: data.length } });
    return ok({ id: row.id, url: `/api/uploads/${row.id}`, mimeType: declared, size: data.length }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
