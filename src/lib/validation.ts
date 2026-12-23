/** Zod schemas for all external input. Every route handler validates here. */
import { z } from "zod";

const emailRegex = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export const emailSchema = z.string().trim().toLowerCase().max(200).regex(emailRegex, "E-mail inválido.");

export const passwordSchema = z.string().min(8, "Senha curta.").max(200);

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(2).max(60),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
  totp: z.string().trim().max(10).optional(),
});

export const forgotSchema = z.object({ email: emailSchema });

export const resetSchema = z.object({
  token: z.string().min(10).max(200),
  password: passwordSchema,
});

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  bio: z.string().max(600).optional(),
  locale: z.enum(["pt-BR", "en"]).optional(),
  theme: z.string().max(40).optional(),
  avatarUrl: z.string().max(500).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export const campaignCreateSchema = z.object({
  name: z.string().trim().min(2).max(90),
  description: z.string().max(2000).optional(),
  systemId: z.string().uuid().optional().nullable(),
  systemName: z.string().trim().max(60).optional(),
  visibility: z.enum(["private", "public"]).optional(),
  joinPassword: z.string().max(80).optional(),
  maxPlayers: z.number().int().min(1).max(20).optional(),
  coverUrl: z.string().max(500).optional().nullable(),
});

export const campaignUpdateSchema = campaignCreateSchema.partial().extend({
  settings: z.record(z.string(), z.unknown()).optional(),
  archived: z.boolean().optional(),
});

export const joinSchema = z.object({
  password: z.string().max(80).optional(),
});

export const inviteSchema = z.object({
  role: z.enum(["gm", "player", "spectator"]).default("player"),
  maxUses: z.number().int().min(0).max(100).optional(),
  expiresInHours: z.number().int().min(1).max(24 * 60).optional(),
});

export const sheetFieldSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(80),
  type: z.enum(["text", "textarea", "number", "checkbox", "select", "bar", "list", "image"]),
  options: z.array(z.string().max(60)).max(40).optional(),
  defaultValue: z.union([z.string().max(500), z.number(), z.boolean()]).optional(),
  private: z.boolean().optional(),
  max: z.number().optional(),
  hint: z.string().max(200).optional(),
});

export const sheetSectionSchema = z.object({
  id: z.string().min(1).max(60),
  title: z.string().min(1).max(80),
  fields: z.array(sheetFieldSchema).max(60),
});

export const sheetSchemaZ = z.object({
  sections: z.array(sheetSectionSchema).max(30),
});

export const assetPublishSchema = z.object({
  kind: z.enum(["map", "token", "object", "texture", "illustration", "scenario", "audio"]),
  name: z.string().trim().min(2).max(90),
  description: z.string().max(1500).optional(),
  url: z.string().min(1).max(500),
  thumbnailUrl: z.string().max(500).optional().nullable(),
  category: z.string().max(40).optional(),
  tags: z.array(z.string().max(30)).max(20).optional(),
  license: z.string().max(60).optional(),
  isPublic: z.boolean().optional(),
});

export const reportSchema = z.object({
  targetType: z.enum(["asset", "user", "comment", "campaign"]),
  targetId: z.string().min(1).max(80),
  reason: z.string().trim().min(3).max(200),
  details: z.string().max(1500).optional(),
});

export const obsidianConfigSchema = z.object({
  name: z.string().trim().min(2).max(80),
  campaignId: z.string().uuid().nullable().optional(),
  folder: z.string().trim().max(120).optional(),
  vaultName: z.string().trim().max(120).optional(),
  mapping: z.record(z.string(), z.boolean()).optional(),
});

export const obsidianPushSchema = z.object({
  files: z
    .array(
      z.object({
        path: z.string().min(1).max(300),
        title: z.string().max(200).optional(),
        content: z.string().max(200_000),
        kind: z.enum(["note", "handout", "clue", "quest", "secret", "timeline", "npc", "location"]).optional(),
        mtime: z.number().optional(),
      }),
    )
    .max(200),
});

export const aiGenerateSchema = z.object({
  prompt: z.string().trim().min(3).max(600),
  kind: z.enum(["map", "token", "illustration", "texture"]).default("illustration"),
  size: z.enum(["512x512", "1024x1024", "1024x1536"]).default("1024x1024"),
});

export function formatZodError(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return "Dados inválidos.";
  const path = first.path.join(".");
  return path ? `${path}: ${first.message}` : first.message;
}
