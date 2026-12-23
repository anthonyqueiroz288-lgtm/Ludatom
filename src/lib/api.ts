import { NextResponse } from "next/server";

/** Uniform JSON responses and error handling for all route handlers. */
export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data as unknown as Record<string, unknown>, { status });
}

export function fail(status: number, message: string, extra?: Record<string, unknown>): NextResponse {
  return NextResponse.json({ error: message, ...(extra ?? {}) }, { status });
}

export function handleApiError(error: unknown): NextResponse {
  if (error && typeof error === "object" && "status" in error && "message" in error) {
    const status = Number((error as { status: unknown }).status);
    const message = String((error as { message: unknown }).message);
    if (Number.isFinite(status) && status >= 400 && status < 600) return fail(status, message);
  }
  console.error("[ludatom] unhandled API error", error);
  return fail(500, "Erro interno do servidor.");
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    const text = await request.text();
    if (!text) return {};
    return JSON.parse(text) as unknown;
  } catch {
    throw Object.assign(new Error("JSON inválido no corpo da requisição."), { status: 400 });
  }
}

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}
