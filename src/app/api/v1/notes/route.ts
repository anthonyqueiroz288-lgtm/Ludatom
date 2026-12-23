import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { journalEntries, obsidianConfigs, obsidianLinks, obsidianSyncLogs } from "@/db/schema";
import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { logAudit } from "@/lib/audit";
import { sha256 } from "@/lib/server/crypto";
import { formatZodError, obsidianPushSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Token-authenticated bridge for the Obsidian plugin.
 * GET  -> pull shared entries of the linked campaign (path + hash + content).
 * POST -> push vault notes into the campaign journal with conflict detection.
 * Nothing is ever read from or written to a vault without an explicit token.
 */
async function resolveConfig(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;
  const [config] = await db
    .select()
    .from(obsidianConfigs)
    .where(and(eq(obsidianConfigs.tokenHash, sha256(token)), isNull(obsidianConfigs.revokedAt)))
    .limit(1);
  return config ?? null;
}

function contentHash(title: string, body: string): string {
  return sha256(`${title}\n${body}`);
}

const ALLOWED_KINDS = ["note", "handout", "clue", "quest", "secret", "timeline", "npc", "location"] as const;
type EntryKind = (typeof ALLOWED_KINDS)[number];

function kindAllowed(mapping: Record<string, boolean>, kind: string): boolean {
  if (kind === "secret") return mapping.secret === true;
  if (Object.keys(mapping).length === 0) return true;
  return mapping[kind] !== false;
}

function isEntryKind(value: unknown): value is EntryKind {
  return typeof value === "string" && (ALLOWED_KINDS as readonly string[]).includes(value);
}

function deriveTitle(file: { title?: string; path: string; content: string }): string {
  if (file.title) return file.title.slice(0, 140);
  const heading = /^#{1,3}\s+(.+)$/m.exec(file.content);
  if (heading) return heading[1].trim().slice(0, 140);
  const base = file.path.split("/").pop() ?? file.path;
  return base.replace(/\.md$/i, "").slice(0, 140) || "Nota do Obsidian";
}

export async function GET(request: Request) {
  try {
    const config = await resolveConfig(request);
    if (!config) return fail(401, "Token inválido ou revogado.");
    if (!config.campaignId) return fail(409, "Vincule uma campanha a esta integração no painel do LUDATOM.");
    const url = new URL(request.url);
    const since = url.searchParams.get("since");

    const entries = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.campaignId, config.campaignId))
      .orderBy(desc(journalEntries.updatedAt))
      .limit(500);

    const mappings = { ...(config.mapping as Record<string, boolean>) };
    const filtered = entries.filter((entry) => {
      if (!kindAllowed(mappings, entry.kind)) return false;
      if (since) {
        const sinceDate = new Date(since);
        if (!Number.isNaN(sinceDate.getTime()) && entry.updatedAt.getTime() <= sinceDate.getTime()) return false;
      }
      return true;
    });

    return ok({
      campaignId: config.campaignId,
      folder: config.folder,
      entries: filtered.map((entry) => ({
        externalPath: entry.externalId ?? `${config.folder}/${entry.title.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-")}.md`,
        entryId: entry.id,
        title: entry.title,
        body: entry.body,
        kind: entry.kind,
        visibility: entry.visibility,
        updatedAt: entry.updatedAt.toISOString(),
        hash: contentHash(entry.title, entry.body),
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const config = await resolveConfig(request);
    if (!config) return fail(401, "Token inválido ou revogado.");
    if (!config.campaignId) return fail(409, "Vincule uma campanha a esta integração no painel do LUDATOM.");
    const parsed = obsidianPushSchema.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, formatZodError(parsed.error));

    const mappings = config.mapping as Record<string, boolean>;
    const conflicts: Array<{ path: string; reason: string; localUpdatedAt: string }> = [];
    let pushed = 0;
    let skipped = 0;

    for (const file of parsed.data.files) {
      const kind: EntryKind = isEntryKind(file.kind) ? file.kind : "note";
      if (!kindAllowed(mappings, kind)) {
        skipped += 1;
        continue;
      }
      const hash = contentHash(file.title ?? deriveTitle(file), file.content);
      const title = deriveTitle(file);

      const [link] = await db
        .select()
        .from(obsidianLinks)
        .where(and(eq(obsidianLinks.configId, config.id), eq(obsidianLinks.externalPath, file.path)))
        .limit(1);

      if (!link) {
        const [created] = await db
          .insert(journalEntries)
          .values({
            campaignId: config.campaignId,
            authorId: config.userId,
            title,
            body: file.content,
            kind,
            visibility: "gm",
            externalId: file.path,
          })
          .returning();
        await db.insert(obsidianLinks).values({ configId: config.id, entryId: created.id, externalPath: file.path, contentHash: hash, direction: "pull" });
        pushed += 1;
        continue;
      }

      if (link.contentHash === hash) {
        skipped += 1;
        continue;
      }

      const [entry] = link.entryId
        ? await db.select().from(journalEntries).where(eq(journalEntries.id, link.entryId)).limit(1)
        : [];
      if (!entry) {
        await db.delete(obsidianLinks).where(eq(obsidianLinks.id, link.id));
        skipped += 1;
        continue;
      }

      const localHash = contentHash(entry.title, entry.body);
      const localChangedSinceSync = localHash !== link.contentHash && entry.updatedAt.getTime() > link.lastSyncedAt.getTime() + 2000;
      if (localChangedSinceSync) {
        conflicts.push({ path: file.path, reason: "A nota foi alterada no LUDATOM depois da última sincronização.", localUpdatedAt: entry.updatedAt.toISOString() });
        continue;
      }

      await db
        .update(journalEntries)
        .set({ title, body: file.content, kind, updatedAt: new Date() })
        .where(eq(journalEntries.id, entry.id));
      await db.update(obsidianLinks).set({ contentHash: hash, lastSyncedAt: new Date(), direction: "pull" }).where(eq(obsidianLinks.id, link.id));
      pushed += 1;
    }

    await db.insert(obsidianSyncLogs).values({
      configId: config.id,
      pushed,
      pulled: 0,
      conflicts: conflicts.length,
      details: { conflicts, files: parsed.data.files.length, skipped },
    });
    await db.update(obsidianConfigs).set({ lastSyncAt: new Date() }).where(eq(obsidianConfigs.id, config.id));
    await logAudit({ actorId: config.userId, action: "obsidian.push", targetType: "obsidian_config", targetId: config.id, metadata: { pushed, conflicts: conflicts.length } });

    return ok({ pushed, skipped, conflicts, total: parsed.data.files.length });
  } catch (error) {
    return handleApiError(error);
  }
}
