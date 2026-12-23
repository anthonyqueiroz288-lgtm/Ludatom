"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime, getJson, postJson } from "@/lib/client";

interface AdminData {
  viewer: { id: string; role: string };
  canAdmin: boolean;
  stats: { users: number; campaigns: number; assets: number; openReports: number; activeSessions: number; roomEvents: number };
  reports: Array<{
    id: string;
    targetType: string;
    targetId: string;
    reason: string;
    details: string;
    status: string;
    createdAt: string;
    resolutionNotes: string | null;
    reporterName: string | null;
  }>;
  users: Array<{
    id: string;
    email: string;
    displayName: string;
    handle: string;
    role: string;
    disabledAt: string | null;
    createdAt: string;
    lastSeenAt: string | null;
    emailVerified: boolean;
    twoFactorEnabled: boolean;
  }>;
  auditLogs: Array<{
    id: number;
    action: string;
    targetType: string | null;
    targetId: string | null;
    metadata: Record<string, unknown>;
    ip: string | null;
    createdAt: string;
    actorName: string | null;
  }>;
  settings: Array<{ key: string; value: Record<string, unknown>; updatedAt: string }>;
}

const ROLES = ["superadmin", "admin", "moderator", "user"];

export default function AdminPanel() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await getJson<AdminData>("/api/admin");
      setData(result);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Acesso negado ao painel administrativo.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(action: string, payload: Record<string, unknown>, message: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await postJson(`/api/admin/${action}`, payload);
      setNotice(message);
      await load();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Ação não autorizada.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <div className="space-y-3">
        {error && <p role="alert" className="rounded-lg border border-[color:var(--color-blood)] px-4 py-2 text-sm">{error}</p>}
        {!error && <p className="text-sm text-[color:var(--color-ink-soft)]">Carregando painel administrativo…</p>}
      </div>
    );
  }

  const isSuperadmin = data.viewer.role === "superadmin";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-3xl">Administração</h1>
        <p className="text-sm text-[color:var(--color-ink-soft)]">
          Função atual: <strong>{data.viewer.role}</strong>. Operações críticas exigem autorização no servidor e ficam registradas na auditoria.
        </p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-[color:var(--color-blood)] bg-[color:var(--color-blood)]/10 px-4 py-2 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-4 py-2 text-sm">{notice}</p>}

      <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Usuários", value: data.stats.users },
          { label: "Campanhas", value: data.stats.campaigns },
          { label: "Recursos", value: data.stats.assets },
          { label: "Denúncias abertas", value: data.stats.openReports },
          { label: "Sessões ativas", value: data.stats.activeSessions },
          { label: "Eventos de sala", value: data.stats.roomEvents },
        ].map((stat) => (
          <div key={stat.label} className="panel p-3 text-center">
            <p className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">{stat.label}</p>
            <p className="font-display text-2xl">{stat.value}</p>
          </div>
        ))}
      </section>

      <section className="panel p-5">
        <h2 className="panel-title">Denúncias ({data.reports.length})</h2>
        <ul className="mt-3 space-y-2">
          {data.reports.map((report) => (
            <li key={report.id} className="rounded-lg border border-[color:var(--color-border)] p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="badge">{report.targetType}</span> <code className="text-xs">{report.targetId}</code>
                  <span className="badge ml-1">{report.status}</span>
                  <span className="block text-xs text-[color:var(--color-ink-soft)]">
                    {report.reporterName ?? "anônimo"} · {formatDateTime(report.createdAt)}
                  </span>
                </span>
                {report.status === "open" && (
                  <span className="flex gap-1">
                    <button className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => act("resolve-report", { reportId: report.id, status: "dismissed" }, "Denúncia arquivada.")}>
                      Arquivar
                    </button>
                    <button className="btn btn-danger px-2 py-1 text-xs" disabled={busy} onClick={() => act("resolve-report", { reportId: report.id, status: "actioned", notes: "Providência aplicada" }, "Denúncia marcada como ação aplicada.")}>
                      Ação aplicada
                    </button>
                  </span>
                )}
              </div>
              <p className="mt-1">
                <strong>Motivo:</strong> {report.reason}
              </p>
              {report.details && <p className="text-xs text-[color:var(--color-ink-soft)]">{report.details}</p>}
              {report.resolutionNotes && <p className="text-xs text-[color:var(--color-ink-soft)]">Resolução: {report.resolutionNotes}</p>}
              {report.targetType === "asset" && (
                <button className="btn btn-ghost mt-1 px-2 py-1 text-xs" disabled={busy} onClick={() => act("delete-asset", { assetId: report.targetId }, "Recurso removido.")}>
                  Excluir recurso denunciado
                </button>
              )}
            </li>
          ))}
          {data.reports.length === 0 && <p className="text-sm text-[color:var(--color-ink-soft)]">Nenhuma denúncia registrada.</p>}
        </ul>
      </section>

      {data.canAdmin && (
        <section className="panel p-5">
          <h2 className="panel-title">Usuários ({data.users.length})</h2>
          <div className="scroll-thin mt-3 max-h-[420px] overflow-y-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">
                <tr>
                  <th className="py-2">Conta</th>
                  <th className="py-2">Função</th>
                  <th className="py-2">Segurança</th>
                  <th className="py-2">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((user) => (
                  <tr key={user.id} className="border-t border-[color:var(--color-border)]">
                    <td className="py-2">
                      <span className="block font-medium">{user.displayName}</span>
                      <span className="block text-xs text-[color:var(--color-ink-soft)]">
                        {user.email} · @{user.handle} · criado {formatDateTime(user.createdAt)}
                      </span>
                    </td>
                    <td className="py-2">
                      {isSuperadmin ? (
                        <select
                          className="select max-w-[140px]"
                          value={user.role}
                          disabled={busy || user.id === data.viewer.id}
                          onChange={(event) => act("set-role", { userId: user.id, role: event.target.value }, "Função atualizada.")}
                          aria-label={`Função de ${user.displayName}`}
                        >
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="badge">{user.role}</span>
                      )}
                    </td>
                    <td className="py-2 text-xs text-[color:var(--color-ink-soft)]">
                      {user.emailVerified ? "e-mail ✓" : "e-mail não verificado"} · {user.twoFactorEnabled ? "2FA ✓" : "sem 2FA"}
                      {user.disabledAt && <span className="badge ml-1">desativado</span>}
                    </td>
                    <td className="py-2">
                      <span className="flex flex-wrap gap-1">
                        {user.disabledAt ? (
                          <button className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => act("enable-user", { userId: user.id }, "Usuário reativado.")}>
                            Reativar
                          </button>
                        ) : (
                          <button
                            className="btn btn-ghost px-2 py-1 text-xs"
                            disabled={busy || user.id === data.viewer.id}
                            onClick={() => {
                              if (window.confirm(`Desativar ${user.displayName}? As sessões serão encerradas.`)) {
                                void act("disable-user", { userId: user.id }, "Usuário desativado.");
                              }
                            }}
                          >
                            Desativar
                          </button>
                        )}
                        <button className="btn btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => act("revoke-user-sessions", { userId: user.id }, "Sessões encerradas.")}>
                          Encerrar sessões
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {data.canAdmin && (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="panel p-5">
            <h2 className="panel-title">Auditoria (últimos eventos)</h2>
            <ul className="scroll-thin mt-3 max-h-[380px] space-y-1 overflow-y-auto text-xs">
              {data.auditLogs.map((log) => (
                <li key={log.id} className="rounded border border-[color:var(--color-border)] px-2 py-1">
                  <strong>{log.action}</strong> · {log.actorName ?? "sistema"} · {formatDateTime(log.createdAt)}
                  <span className="block text-[color:var(--color-ink-soft)]">
                    {log.targetType ?? "—"} {log.targetId ?? ""} {log.ip ? `· ${log.ip}` : ""} {Object.keys(log.metadata ?? {}).length ? `· ${JSON.stringify(log.metadata).slice(0, 120)}` : ""}
                  </span>
                </li>
              ))}
              {data.auditLogs.length === 0 && <p className="text-[color:var(--color-ink-soft)]">Sem registros.</p>}
            </ul>
          </section>

          <section className="panel p-5">
            <h2 className="panel-title">Configurações globais</h2>
            <ul className="mt-3 space-y-2 text-xs">
              {data.settings.map((setting) => (
                <li key={setting.key} className="rounded border border-[color:var(--color-border)] px-2 py-1">
                  <strong>{setting.key}</strong> = <code>{JSON.stringify(setting.value)}</code>
                  <span className="block text-[color:var(--color-ink-soft)]">atualizado {formatDateTime(setting.updatedAt)}</span>
                </li>
              ))}
            </ul>
            {isSuperadmin ? (
              <form
                className="mt-3 space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  let value: Record<string, unknown> = {};
                  try {
                    value = JSON.parse(String(form.get("value") ?? "{}")) as Record<string, unknown>;
                  } catch {
                    setError("JSON inválido no valor da configuração.");
                    return;
                  }
                  void act("global-setting", { key: String(form.get("key") ?? ""), value }, "Configuração global salva.");
                }}
              >
                <input className="input" name="key" placeholder="chave (ex.: registro_aberto)" required maxLength={80} />
                <input className="input" name="value" placeholder='{"enabled": true}' defaultValue="{}" />
                <button className="btn btn-primary w-full" disabled={busy}>Salvar configuração global</button>
              </form>
            ) : (
              <p className="mt-3 text-xs text-[color:var(--color-ink-soft)]">Somente superadministradores alteram configurações globais.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
