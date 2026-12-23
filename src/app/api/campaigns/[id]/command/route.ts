import { fail, handleApiError, ok, readJson } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { runCommand } from "@/lib/commands";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const user = await requireUser();
    const limit = rateLimit(`command:${user.id}:${id}`, 900, 60_000, 30_000);
    if (!limit.ok) return fail(429, `Muitas ações em pouco tempo. Aguarde ${limit.retryAfterSeconds}s.`);
    const result = await runCommand(user, id, await readJson(request));
    return ok(result);
  } catch (error) {
    return handleApiError(error);
  }
}
