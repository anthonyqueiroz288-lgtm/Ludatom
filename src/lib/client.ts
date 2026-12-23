/** Client-side fetch helpers with consistent error handling. */
export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : {};
  if (!response.ok) {
    const message = typeof data === "object" && data && "error" in data ? String((data as { error: unknown }).error) : `Erro ${response.status}`;
    throw new Error(message);
  }
  return data as T;
}

export function postCommand<T = Record<string, unknown>>(campaignId: string, command: unknown): Promise<T> {
  return apiRequest<T>(`/api/campaigns/${campaignId}/command`, { method: "POST", body: JSON.stringify(command) });
}

export function postJson<T = Record<string, unknown>>(url: string, body: unknown): Promise<T> {
  return apiRequest<T>(url, { method: "POST", body: JSON.stringify(body) });
}

export function patchJson<T = Record<string, unknown>>(url: string, body: unknown): Promise<T> {
  return apiRequest<T>(url, { method: "PATCH", body: JSON.stringify(body) });
}

export function getJson<T>(url: string): Promise<T> {
  return apiRequest<T>(url);
}

/** Deterministic colour from a string — used for token medallions and avatars. */
export function colorFromString(value: string): string {
  const palette = ["#c9a227", "#7c9a5c", "#b5654a", "#5c7a9a", "#8a6f9a", "#a67c52", "#4f8a7a", "#9a5c6b"];
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) % 100000;
  return palette[hash % palette.length];
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return "—";
  }
}
