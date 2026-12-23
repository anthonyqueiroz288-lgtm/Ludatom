import { and, count, eq, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { authTokens, sessions, users } from "@/db/schema";
import { fail, handleApiError, ok, readJson, clientIp } from "@/lib/api";
import { HttpError, createSession, destroyCurrentSession, getSessionUser, requireUser } from "@/lib/auth/session";
import { checkPasswordPolicy, hashPassword, verifyPassword } from "@/lib/auth/password";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/auth/totp";
import { logAudit } from "@/lib/audit";
import { sendMail } from "@/lib/email";
import { rateLimit } from "@/lib/rateLimit";
import { hashSessionToken, randomToken, shortCode } from "@/lib/server/crypto";
import { slugify } from "@/lib/utils";
import { forgotSchema, formatZodError, loginSchema, registerSchema, resetSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEV_RESET_FLAG = process.env.LUDATOM_INSECURE_DEV_RESET === "1";

function publicUser(user: typeof users.$inferSelect) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    handle: user.handle,
    role: user.role,
    avatarUrl: user.avatarUrl,
    locale: user.locale,
    theme: user.theme,
    emailVerified: Boolean(user.emailVerifiedAt),
    twoFactorEnabled: user.twoFactorEnabled,
  };
}

async function uniqueHandle(displayName: string): Promise<string> {
  const base = slugify(displayName) || "aventureiro";
  for (let i = 0; i < 5; i += 1) {
    const candidate = i === 0 ? `${base}-${shortCode(4).toLowerCase()}` : `${base}-${shortCode(6).toLowerCase()}`;
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.handle, candidate)).limit(1);
    if (!existing) return candidate;
  }
  return `user-${randomToken(4)}`;
}

async function issueEmailToken(userId: string, kind: "email_verify" | "password_reset", ttlHours: number): Promise<string> {
  const token = randomToken(24);
  await db.insert(authTokens).values({
    userId,
    kind,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + ttlHours * 3600 * 1000),
  });
  return token;
}

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  const ip = clientIp(request);
  const origin = new URL(request.url).origin;
  try {
    switch (action) {
      case "register": {
        const limit = rateLimit(`register:${ip}`, 8, 10 * 60_000, 10 * 60_000);
        if (!limit.ok) return fail(429, `Muitas tentativas. Tente novamente em ${limit.retryAfterSeconds}s.`);
        const parsed = registerSchema.safeParse(await readJson(request));
        if (!parsed.success) return fail(400, formatZodError(parsed.error));
        const { email, password, displayName } = parsed.data;
        const policy = checkPasswordPolicy(password);
        if (!policy.ok) return fail(400, policy.message ?? "Senha inválida.");

        const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
        if (existing) return fail(409, "Já existe uma conta com este e-mail.");

        const [{ value: total }] = await db.select({ value: count() }).from(users);
        const role = Number(total) === 0 ? "superadmin" : "user";

        const [user] = await db
          .insert(users)
          .values({
            email,
            passwordHash: await hashPassword(password),
            displayName,
            handle: await uniqueHandle(displayName),
            role,
          })
          .returning();

        const verifyToken = await issueEmailToken(user.id, "email_verify", 48);
        const verifyUrl = `${origin}/verificar-email?token=${verifyToken}`;
        const mail = await sendMail({
          to: email,
          subject: "Confirme seu e-mail no LUDATOM",
          text: `Bem-vindo ao LUDATOM, ${displayName}!\n\nConfirme seu e-mail: ${verifyUrl}\n\nSe você não criou esta conta, ignore esta mensagem.`,
        });

        await createSession(user.id);
        await logAudit({ actorId: user.id, action: "auth.register", targetType: "user", targetId: user.id, metadata: { role } });

        return ok({
          user: publicUser(user),
          firstUser: role === "superadmin",
          emailDelivered: mail.delivered,
          verifyUrl: mail.delivered ? undefined : verifyUrl,
          notice: mail.delivered
            ? undefined
            : "Envio de e-mail não configurado neste servidor. Use o link de verificação exibido para confirmar sua conta.",
        });
      }

      case "login": {
        const parsed = loginSchema.safeParse(await readJson(request));
        if (!parsed.success) return fail(400, formatZodError(parsed.error));
        const { email, password, totp } = parsed.data;
        const limit = rateLimit(`login:${email}:${ip}`, 8, 5 * 60_000, 10 * 60_000);
        if (!limit.ok) return fail(429, `Muitas tentativas de login. Aguarde ${limit.retryAfterSeconds}s.`);

        const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        const valid = user ? await verifyPassword(password, user.passwordHash) : await verifyPassword(password, "scrypt$16384$8$1$00$00");
        if (!user || !valid) {
          await logAudit({ actorId: null, action: "auth.login_failed", targetType: "user", targetId: user?.id ?? email, metadata: { ip } });
          return fail(401, "E-mail ou senha incorretos.");
        }
        if (user.disabledAt) return fail(403, "Conta desativada. Fale com um administrador.");
        if (user.twoFactorEnabled && user.twoFactorSecret) {
          if (!totp) return fail(401, "Código de verificação necessário.", { requires2fa: true });
          if (!verifyTotp(user.twoFactorSecret, totp)) return fail(401, "Código de verificação inválido.");
        }
        await createSession(user.id);
        await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, user.id));
        await logAudit({ actorId: user.id, action: "auth.login", targetType: "user", targetId: user.id });
        return ok({ user: publicUser(user) });
      }

      case "logout": {
        await destroyCurrentSession();
        return ok({ loggedOut: true });
      }

      case "forgot": {
        const parsed = forgotSchema.safeParse(await readJson(request));
        if (!parsed.success) return fail(400, formatZodError(parsed.error));
        const limit = rateLimit(`forgot:${ip}`, 6, 15 * 60_000, 15 * 60_000);
        if (!limit.ok) return fail(429, `Muitas solicitações. Aguarde ${limit.retryAfterSeconds}s.`);

        const [user] = await db.select().from(users).where(eq(users.email, parsed.data.email)).limit(1);
        let devUrl: string | undefined;
        let delivered = false;
        if (user) {
          const token = await issueEmailToken(user.id, "password_reset", 2);
          const resetUrl = `${origin}/redefinir-senha?token=${token}`;
          const mail = await sendMail({
            to: user.email,
            subject: "Redefinição de senha — LUDATOM",
            text: `Recebemos um pedido de redefinição de senha.\n\nUse este link em até 2 horas: ${resetUrl}\n\nSe não foi você, ignore esta mensagem.`,
          });
          delivered = mail.delivered;
          if (!delivered && DEV_RESET_FLAG) devUrl = resetUrl;
          await logAudit({ actorId: user.id, action: "auth.forgot_password", targetType: "user", targetId: user.id });
        }
        return ok({
          requested: true,
          emailDelivered: delivered,
          resetUrl: devUrl,
          notice: delivered
            ? "Se o e-mail existir, enviaremos as instruções."
            : "Envio de e-mail não está configurado neste servidor. Peça a um administrador para gerar o link de recuperação (ou ative LUDATOM_INSECURE_DEV_RESET=1 apenas em ambiente local).",
        });
      }

      case "reset": {
        const parsed = resetSchema.safeParse(await readJson(request));
        if (!parsed.success) return fail(400, formatZodError(parsed.error));
        const policy = checkPasswordPolicy(parsed.data.password);
        if (!policy.ok) return fail(400, policy.message ?? "Senha inválida.");
        const tokenHash = hashSessionToken(parsed.data.token);
        const [row] = await db
          .select()
          .from(authTokens)
          .where(and(eq(authTokens.tokenHash, tokenHash), eq(authTokens.kind, "password_reset"), isNull(authTokens.usedAt)))
          .limit(1);
        if (!row || row.expiresAt.getTime() < Date.now()) return fail(400, "Link inválido ou expirado.");
        await db.update(users).set({ passwordHash: await hashPassword(parsed.data.password), updatedAt: new Date() }).where(eq(users.id, row.userId));
        await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, row.id));
        await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, row.userId));
        await logAudit({ actorId: row.userId, action: "auth.password_reset", targetType: "user", targetId: row.userId });
        return ok({ reset: true });
      }

      case "verify-email": {
        const body = (await readJson(request)) as { token?: string };
        if (!body.token) return fail(400, "Token ausente.");
        const tokenHash = hashSessionToken(body.token);
        const [row] = await db
          .select()
          .from(authTokens)
          .where(and(eq(authTokens.tokenHash, tokenHash), eq(authTokens.kind, "email_verify"), isNull(authTokens.usedAt)))
          .limit(1);
        if (!row || row.expiresAt.getTime() < Date.now()) return fail(400, "Link inválido ou expirado.");
        await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, row.userId));
        await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, row.id));
        return ok({ verified: true });
      }

      case "resend-verification": {
        const user = await requireUser();
        const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
        if (!row) return fail(404, "Usuário não encontrado.");
        if (row.emailVerifiedAt) return ok({ alreadyVerified: true });
        const token = await issueEmailToken(row.id, "email_verify", 48);
        const verifyUrl = `${origin}/verificar-email?token=${token}`;
        const mail = await sendMail({ to: row.email, subject: "Confirme seu e-mail no LUDATOM", text: `Confirme seu e-mail: ${verifyUrl}` });
        return ok({ emailDelivered: mail.delivered, verifyUrl: mail.delivered ? undefined : verifyUrl });
      }

      case "2fa-setup": {
        const user = await requireUser();
        const secret = generateTotpSecret();
        await db.update(users).set({ twoFactorSecret: secret, twoFactorEnabled: false }).where(eq(users.id, user.id));
        return ok({ secret, uri: totpUri(secret, user.email) });
      }

      case "2fa-enable": {
        const user = await requireUser();
        const body = (await readJson(request)) as { code?: string };
        const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
        if (!row?.twoFactorSecret) return fail(400, "Inicie a configuração do 2FA primeiro.");
        if (!body.code || !verifyTotp(row.twoFactorSecret, body.code)) return fail(400, "Código inválido.");
        await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, user.id));
        await logAudit({ actorId: user.id, action: "auth.2fa_enabled", targetType: "user", targetId: user.id });
        return ok({ enabled: true });
      }

      case "2fa-disable": {
        const user = await requireUser();
        const body = (await readJson(request)) as { password?: string };
        const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
        if (!row || !(await verifyPassword(body.password ?? "", row.passwordHash))) return fail(401, "Senha incorreta.");
        await db.update(users).set({ twoFactorEnabled: false, twoFactorSecret: null }).where(eq(users.id, user.id));
        await logAudit({ actorId: user.id, action: "auth.2fa_disabled", targetType: "user", targetId: user.id });
        return ok({ disabled: true });
      }

      case "revoke-sessions": {
        const user = await requireUser();
        await db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
        return ok({ revoked: true });
      }

      default:
        return fail(404, "Ação de autenticação desconhecida.");
    }
  } catch (error) {
    return handleApiError(error);
  }
}

export async function GET(_request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  try {
    if (action === "providers") {
      return ok({
        google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
        discord: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
        email: true,
        mailDelivery: Boolean(process.env.RESEND_API_KEY && process.env.LUDATOM_MAIL_FROM),
      });
    }
    const user = await getSessionUser();
    if (!user) return ok({ user: null });
    return ok({ user });
  } catch (error) {
    if (error instanceof HttpError) return fail(error.status, error.message);
    return handleApiError(error);
  }
}
