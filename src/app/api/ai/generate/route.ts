import { eq } from "drizzle-orm";
import { db } from "@/db";
import { aiGenerations, assets, uploads } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { sha256 } from "@/lib/server/crypto";
import { aiGenerateSchema, formatZodError } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Optional AI image generation. The provider key never leaves the server.
 * Supported providers: OpenAI (OPENAI_API_KEY). Without a key the route
 * reports 501 and explains exactly what must be configured.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`ai:${user.id}`, 10, 10 * 60_000);
    if (!limit.ok) return fail(429, `Limite de gerações atingido. Aguarde ${limit.retryAfterSeconds}s.`);

    const parsed = aiGenerateSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));
    const input = parsed.data;

    const openaiKey = process.env.OPENAI_API_KEY;
    if (!openaiKey) {
      return fail(501, "Geração por IA não configurada. Defina OPENAI_API_KEY no servidor para habilitar (provedor suportado: OpenAI Images).", {
        provider: "unconfigured",
      });
    }

    const [generation] = await db
      .insert(aiGenerations)
      .values({ userId: user.id, provider: "openai", prompt: input.prompt, status: "pending" })
      .returning();

    const model = process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1";
    const response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt: input.prompt, size: input.size, n: 1 }),
    });

    if (!response.ok) {
      const detail = await response.text();
      await db.update(aiGenerations).set({ status: "failed", error: `HTTP ${response.status}: ${detail.slice(0, 240)}` }).where(eq(aiGenerations.id, generation.id));
      return fail(502, `O provedor de IA retornou erro (${response.status}). Verifique a chave e o modelo configurados.`);
    }

    const json = (await response.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const item = json.data?.[0];
    if (!item) {
      await db.update(aiGenerations).set({ status: "failed", error: "Resposta sem imagem" }).where(eq(aiGenerations.id, generation.id));
      return fail(502, "O provedor não retornou imagem.");
    }

    let dataUrlOrExternal: string;
    let uploadId: string | null = null;
    if (item.b64_json) {
      const buffer = Buffer.from(item.b64_json, "base64");
      const digest = sha256(buffer);
      const [upload] = await db
        .insert(uploads)
        .values({
          ownerId: user.id,
          filename: `ai-${digest.slice(0, 12)}.png`,
          mimeType: "image/png",
          size: buffer.length,
          sha256: digest,
          data: buffer,
        })
        .returning();
      uploadId = upload.id;
      dataUrlOrExternal = `/api/uploads/${upload.id}`;
    } else if (item.url) {
      dataUrlOrExternal = item.url;
    } else {
      return fail(502, "Formato de resposta não reconhecido.");
    }

    const [asset] = await db
      .insert(assets)
      .values({
        ownerId: user.id,
        kind: input.kind,
        name: input.prompt.slice(0, 60),
        description: `Gerado por IA (${model}) a partir do prompt: ${input.prompt}`,
        url: dataUrlOrExternal,
        category: "ai-generated",
        tags: ["ia", input.kind],
        license: "Uso livre gerado por IA — verifique os termos do provedor",
        authorName: user.displayName,
        source: "generated",
        isPublic: false,
        data: { prompt: input.prompt, provider: "openai", model },
      })
      .returning();

    await db.update(aiGenerations).set({ status: "succeeded", assetId: asset.id }).where(eq(aiGenerations.id, generation.id));
    await logAudit({ actorId: user.id, action: "ai.generate", targetType: "asset", targetId: asset.id, metadata: { provider: "openai", uploadId } });

    return ok({ assetId: asset.id, url: dataUrlOrExternal, provider: "openai", model }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
