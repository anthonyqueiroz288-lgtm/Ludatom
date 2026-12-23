import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, assets, gameSystems, maps } from "@/db/schema";
import { LIBRARY_MAPS, SEED_ASSETS, SEED_SYSTEMS, baseLayers } from "@/lib/seedContent";

const SEED_VERSION = 1;

let seedPromise: Promise<void> | null = null;

/** Idempotent bootstrap of presets (systems, library maps, starter assets). */
export function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const [flag] = await db.select().from(appSettings).where(eq(appSettings.key, "seed_version")).limit(1);
  const current = flag ? Number((flag.value as { version?: number }).version ?? 0) : 0;
  if (current >= SEED_VERSION) return;

  for (const system of SEED_SYSTEMS) {
    await db
      .insert(gameSystems)
      .values({
        slug: system.slug,
        name: system.name,
        description: system.description,
        diceStyle: system.diceStyle,
        defaultSheetSchema: system.defaultSheetSchema,
        isPreset: true,
      })
      .onConflictDoNothing();
  }

  for (const map of LIBRARY_MAPS) {
    const [existing] = await db
      .select({ id: maps.id })
      .from(maps)
      .where(and(eq(maps.name, map.name), isNull(maps.campaignId)))
      .limit(1);
    if (existing) continue;
    await db.insert(maps).values({
      campaignId: null,
      ownerId: null,
      name: map.name,
      description: map.description,
      width: map.width,
      height: map.height,
      layers: baseLayers(),
      shapes: map.shapes,
      fog: { enabled: false, mode: "manual", revealed: [], shared: true },
      settings: map.settings,
      isTemplate: true,
      isPublic: true,
      tags: map.tags,
      category: map.category,
      license: map.license,
      authorName: map.authorName,
    });
  }

  for (const asset of SEED_ASSETS) {
    const [existing] = await db.select({ id: assets.id }).from(assets).where(eq(assets.name, asset.name)).limit(1);
    if (existing) continue;
    await db.insert(assets).values({
      ownerId: null,
      kind: asset.kind,
      name: asset.name,
      description: asset.description,
      url: asset.url,
      category: asset.category,
      tags: asset.tags,
      license: "CC-BY-4.0 — LUDATOM",
      authorName: "Equipe LUDATOM",
      source: "seed",
      isPublic: true,
    });
  }

  await db
    .insert(appSettings)
    .values({ key: "seed_version", value: { version: SEED_VERSION } })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: { version: SEED_VERSION }, updatedAt: new Date() } });
}
