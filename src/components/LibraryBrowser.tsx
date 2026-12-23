"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateTime, getJson, patchJson, postJson } from "@/lib/client";

interface AssetRow {
  id: string;
  kind: string;
  name: string;
  description: string;
  url: string;
  category: string;
  tags: string[];
  license: string;
  authorName: string | null;
  source: string;
  isPublic: boolean;
  favourites: number;
  rating: number | null;
  ratingCount: number;
  isMine: boolean;
  isFavourite: boolean;
  createdAt: string;
}

interface CommentRow {
  id: string;
  body: string;
  createdAt: string;
}

const KINDS = [
  { id: "", label: "Todos" },
  { id: "map", label: "Mapas" },
  { id: "token", label: "Tokens" },
  { id: "object", label: "Objetos" },
  { id: "texture", label: "Texturas" },
  { id: "illustration", label: "Ilustrações" },
  { id: "scenario", label: "Cenários" },
];

export default function LibraryBrowser() {
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [facets, setFacets] = useState<{ kinds: Array<{ kind: string; count: number }>; categories: Array<{ category: string; count: number }> }>({
    kinds: [],
    categories: [],
  });
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("recent");
  const [mine, setMine] = useState(false);
  const [favorites, setFavorites] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openComments, setOpenComments] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<string, CommentRow[]>>({});
  const [uploadUrl, setUploadUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (kind) params.set("kind", kind);
      if (category) params.set("category", category);
      if (sort) params.set("sort", sort);
      if (mine) params.set("mine", "1");
      if (favorites) params.set("favorites", "1");
      const data = await getJson<{ assets: AssetRow[]; facets: typeof facets }>(`/api/library?${params.toString()}`);
      setAssets(data.assets);
      setFacets(data.facets);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Falha ao carregar a biblioteca.");
    }
  }, [category, favorites, kind, mine, query, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  async function interact(assetId: string, payload: Record<string, unknown>, successMessage?: string) {
    setError(null);
    try {
      await postJson(`/api/library/${assetId}/interact`, payload);
      if (successMessage) setNotice(successMessage);
      await load();
      if (openComments === assetId) await loadComments(assetId);
    } catch (interactionError) {
      setError(interactionError instanceof Error ? interactionError.message : "Ação indisponível.");
    }
  }

  async function loadComments(assetId: string) {
    try {
      const data = await getJson<{ comments: CommentRow[] }>(`/api/library/${assetId}/interact`);
      setComments((current) => ({ ...current, [assetId]: data.comments }));
    } catch {
      setComments((current) => ({ ...current, [assetId]: [] }));
    }
  }

  async function uploadFile(file: File): Promise<string> {
    const form = new FormData();
    form.append("file", file);
    const response = await fetch("/api/uploads", { method: "POST", body: form });
    const data = (await response.json()) as { url?: string; error?: string };
    if (!response.ok || !data.url) throw new Error(data.error ?? "Falha no envio do arquivo.");
    return data.url;
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-3xl">Biblioteca de recursos</h1>
        <p className="text-sm text-[color:var(--color-ink-soft)]">
          Mapas, tokens, texturas e ilustrações originais do LUDATOM — além do que você e a comunidade publicarem. Todo recurso registra autoria e licença.
        </p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-[color:var(--color-blood)] bg-[color:var(--color-blood)]/10 px-4 py-2 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-[color:var(--color-gold)] bg-[color:var(--color-gold)]/10 px-4 py-2 text-sm">{notice}</p>}

      <section className="panel space-y-3 p-4">
        <div className="flex flex-wrap gap-2">
          <input className="input max-w-xs flex-1" placeholder="Buscar por nome ou descrição" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar" />
          <select className="select max-w-[180px]" value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {facets.categories.map((facet) => (
              <option key={facet.category} value={facet.category}>
                {facet.category} ({facet.count})
              </option>
            ))}
          </select>
          <select className="select max-w-[160px]" value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Ordenar">
            <option value="recent">Mais recentes</option>
            <option value="rating">Melhor avaliados</option>
            <option value="favorites">Mais favoritados</option>
          </select>
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={mine} onChange={(event) => setMine(event.target.checked)} /> Meus envios
          </label>
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={favorites} onChange={(event) => setFavorites(event.target.checked)} /> Favoritos
          </label>
        </div>
        <div className="flex flex-wrap gap-1">
          {KINDS.map((item) => (
            <button key={item.id} className={`chip text-xs ${kind === item.id ? "chip-active" : ""}`} onClick={() => setKind(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {assets.map((asset) => (
            <article key={asset.id} className="panel flex flex-col overflow-hidden">
              <div className="h-32 bg-cover bg-center" style={{ backgroundImage: `url('${asset.url}')`, backgroundColor: "var(--color-leather)" }} aria-hidden />
              <div className="flex flex-1 flex-col gap-1 p-3">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-display text-base leading-tight">{asset.name}</h3>
                  <span className="badge">{asset.kind}</span>
                </div>
                <p className="text-xs text-[color:var(--color-ink-soft)]">
                  {asset.authorName ?? "Autoria não informada"} · {asset.license}
                </p>
                {asset.description && <p className="line-clamp-2 text-xs text-[color:var(--color-ink-soft)]">{asset.description}</p>}
                <p className="text-xs text-[color:var(--color-ink-soft)]">
                  ⭐ {asset.rating ?? "—"} ({asset.ratingCount}) · ♥ {asset.favourites}
                </p>
                <div className="mt-auto flex flex-wrap gap-1 pt-2">
                  <button className="btn px-2 py-1 text-xs" onClick={() => interact(asset.id, { type: "favorite" })}>
                    {asset.isFavourite ? "♥ Favorito" : "♡ Favoritar"}
                  </button>
                  <select
                    className="select max-w-[90px] px-1 py-1 text-xs"
                    defaultValue=""
                    onChange={(event) => {
                      const rating = Number(event.target.value);
                      if (rating >= 1) void interact(asset.id, { type: "rate", rating });
                    }}
                    aria-label="Avaliar"
                  >
                    <option value="">Avaliar</option>
                    {[5, 4, 3, 2, 1].map((value) => (
                      <option key={value} value={value}>
                        {value} ★
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn px-2 py-1 text-xs"
                    onClick={() => {
                      const next = openComments === asset.id ? null : asset.id;
                      setOpenComments(next);
                      if (next) void loadComments(asset.id);
                    }}
                  >
                    💬
                  </button>
                  <button
                    className="btn btn-ghost px-2 py-1 text-xs"
                    onClick={() => {
                      const reason = window.prompt("Motivo da denúncia (moderação):");
                      if (reason && reason.trim().length >= 3) void interact(asset.id, { type: "report", reason }, "Denúncia registrada para a moderação.");
                    }}
                  >
                    ⚠
                  </button>
                  {asset.isMine && (
                    <>
                      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => void patchJson(`/api/library/${asset.id}`, { isPublic: !asset.isPublic }).then(load)}>
                        {asset.isPublic ? "Tornar privado" : "Publicar"}
                      </button>
                      <button
                        className="btn btn-ghost px-2 py-1 text-xs"
                        onClick={() => {
                          if (window.confirm("Excluir este recurso?")) {
                            void fetch(`/api/library/${asset.id}`, { method: "DELETE" }).then(load);
                          }
                        }}
                      >
                        Excluir
                      </button>
                    </>
                  )}
                </div>
                {openComments === asset.id && (
                  <div className="mt-2 space-y-2 rounded border border-[color:var(--color-border)] p-2">
                    {(comments[asset.id] ?? []).map((comment) => (
                      <p key={comment.id} className="text-xs">
                        <span className="text-[color:var(--color-ink-soft)]">{formatDateTime(comment.createdAt)}</span> {comment.body}
                      </p>
                    ))}
                    {(comments[asset.id] ?? []).length === 0 && <p className="text-xs text-[color:var(--color-ink-soft)]">Sem comentários.</p>}
                    <form
                      className="flex gap-1"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        const body = String(form.get("body") ?? "").trim();
                        if (body) void interact(asset.id, { type: "comment", body });
                        event.currentTarget.reset();
                      }}
                    >
                      <input className="input" name="body" placeholder="Comentar…" maxLength={1000} />
                      <button className="btn px-2 py-1 text-xs">Enviar</button>
                    </form>
                  </div>
                )}
              </div>
            </article>
          ))}
          {assets.length === 0 && <p className="text-sm text-[color:var(--color-ink-soft)]">Nenhum recurso encontrado com esses filtros.</p>}
        </div>

        <div className="space-y-4">
          <section className="panel p-4">
            <h2 className="panel-title">Publicar recurso</h2>
            <form
              className="mt-3 space-y-2"
              onSubmit={async (event) => {
                event.preventDefault();
                setBusy(true);
                setError(null);
                const formElement = event.currentTarget;
                const form = new FormData(formElement);
                try {
                  const file = form.get("file");
                  let url = String(form.get("url") ?? "").trim();
                  if (file instanceof File && file.size > 0) url = await uploadFile(file);
                  if (!url) throw new Error("Envie um arquivo ou informe uma URL.");
                  await postJson("/api/library", {
                    kind: String(form.get("kind") ?? "illustration"),
                    name: String(form.get("name") ?? ""),
                    description: String(form.get("description") ?? ""),
                    url,
                    category: String(form.get("category") ?? "generic"),
                    tags: String(form.get("tags") ?? "")
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                    license: String(form.get("license") ?? "CC-BY-4.0"),
                    isPublic: form.get("isPublic") === "on",
                  });
                  setNotice("Recurso publicado na biblioteca.");
                  formElement.reset();
                  setUploadUrl(null);
                  await load();
                } catch (publishError) {
                  setError(publishError instanceof Error ? publishError.message : "Falha ao publicar.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div>
                <label className="label" htmlFor="asset-name">Nome</label>
                <input className="input" id="asset-name" name="name" required maxLength={90} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label" htmlFor="asset-kind">Tipo</label>
                  <select className="select" id="asset-kind" name="kind" defaultValue="illustration">
                    {KINDS.filter((item) => item.id).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="asset-category">Categoria</label>
                  <input className="input" id="asset-category" name="category" defaultValue="generic" maxLength={40} />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="asset-file">Arquivo (PNG, JPEG, WEBP, GIF, MP3, OGG, WAV — até 8 MB)</label>
                <input
                  className="input"
                  id="asset-file"
                  name="file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,audio/mpeg,audio/ogg,audio/wav"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setBusy(true);
                    try {
                      setUploadUrl(await uploadFile(file));
                      setNotice(`Arquivo enviado (${(file.size / 1024).toFixed(0)} KB).`);
                    } catch (uploadError) {
                      setError(uploadError instanceof Error ? uploadError.message : "Falha no envio.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
                {uploadUrl && <p className="mt-1 text-xs text-[color:var(--color-ink-soft)]">Enviado: {uploadUrl}</p>}
              </div>
              <div>
                <label className="label" htmlFor="asset-url">Ou URL externa (http/https)</label>
                <input className="input" id="asset-url" name="url" maxLength={500} placeholder="https://…" />
              </div>
              <div>
                <label className="label" htmlFor="asset-description">Descrição</label>
                <textarea className="textarea" id="asset-description" name="description" rows={2} maxLength={1500} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label" htmlFor="asset-tags">Tags (vírgula)</label>
                  <input className="input" id="asset-tags" name="tags" maxLength={200} />
                </div>
                <div>
                  <label className="label" htmlFor="asset-license">Licença</label>
                  <input className="input" id="asset-license" name="license" defaultValue="CC-BY-4.0" maxLength={60} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isPublic" defaultChecked /> Publicar para a comunidade
              </label>
              <button className="btn btn-primary w-full" disabled={busy}>
                {busy ? "Enviando…" : "Publicar recurso"}
              </button>
              <p className="text-[11px] text-[color:var(--color-ink-soft)]">
                Você mantém a autoria (o nome da sua conta é registrado). Conteúdos públicos podem ser denunciados e moderados.
              </p>
            </form>
          </section>

          <section className="panel p-4">
            <h2 className="panel-title">Geração por IA (opcional)</h2>
            <AiPanel onCreated={load} />
          </section>
        </div>
      </div>
    </div>
  );
}

function AiPanel({ onCreated }: { onCreated: () => Promise<void> | void }) {
  const [prompt, setPrompt] = useState("");
  const [kind, setKind] = useState("illustration");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage(null);
        setResult(null);
        try {
          const data = await postJson<{ url: string }>("/api/ai/generate", { prompt, kind, size: "1024x1024" });
          setResult(data.url);
          setMessage("Imagem gerada e salva na sua biblioteca (privada).");
          await onCreated();
        } catch (generationError) {
          setMessage(generationError instanceof Error ? generationError.message : "Geração indisponível.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <textarea className="textarea" rows={3} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Descreva a imagem: ex. clareira na floresta ao amanhecer, vista de cima, estilo mapa de RPG" maxLength={600} required />
      <div className="flex gap-2">
        <select className="select max-w-[140px]" value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Tipo de imagem">
          <option value="illustration">Ilustração</option>
          <option value="map">Mapa</option>
          <option value="token">Token</option>
          <option value="texture">Textura</option>
        </select>
        <button className="btn btn-primary flex-1" disabled={busy || prompt.trim().length < 3}>
          {busy ? "Gerando…" : "Gerar imagem"}
        </button>
      </div>
      {message && <p className="text-xs text-[color:var(--color-ink-soft)]">{message}</p>}
      {result && (
        <a href={result} target="_blank" rel="noreferrer" className="block overflow-hidden rounded border border-[color:var(--color-border)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={result} alt="Imagem gerada por IA" className="h-40 w-full object-cover" />
        </a>
      )}
      <p className="text-[11px] text-[color:var(--color-ink-soft)]">
        A chave do provedor fica apenas no servidor (OPENAI_API_KEY). Sem a chave, o botão informa exatamente o que falta configurar.
      </p>
    </form>
  );
}
