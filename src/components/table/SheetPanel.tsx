"use client";

import { useEffect, useMemo, useState } from "react";
import { newId } from "@/lib/utils";
import type { TableState } from "@/lib/tableTypes";
import type { SheetData, SheetFieldDef, SheetSchema, SheetSectionDef, SheetValue } from "@/lib/types";

interface SheetPanelProps {
  state: TableState;
  onCommand: (command: Record<string, unknown>) => Promise<unknown>;
}

const FIELD_TYPES: Array<{ id: SheetFieldDef["type"]; label: string }> = [
  { id: "text", label: "Texto curto" },
  { id: "textarea", label: "Texto longo" },
  { id: "number", label: "Número" },
  { id: "checkbox", label: "Caixa de seleção" },
  { id: "select", label: "Seleção" },
  { id: "bar", label: "Barra de recurso" },
  { id: "list", label: "Lista" },
  { id: "image", label: "Imagem (URL)" },
];

export default function SheetPanel({ state, onCommand }: SheetPanelProps) {
  const isGm = state.me.role === "gm";
  const ownCharacters = state.characters.filter((character) => character.ownerId === state.me.userId);
  const [selectedId, setSelectedId] = useState<string>(ownCharacters[0]?.id ?? state.characters[0]?.id ?? "");
  const character = state.characters.find((item) => item.id === selectedId) ?? null;
  const template = character?.templateId ? state.templates.find((item) => item.id === character.templateId) ?? null : null;
  const [draft, setDraft] = useState<SheetData>({});
  const [nameDraft, setNameDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [schemaDraft, setSchemaDraft] = useState<SheetSchema>({ sections: [] });
  const [templateName, setTemplateName] = useState("");
  const [extraKey, setExtraKey] = useState("");

  useEffect(() => {
    if (!character) return;
    setDraft(character.data);
    setNameDraft(character.name);
    setNotesDraft(character.notes);
  }, [character?.id, character?.updatedAt, character]);

  const canEdit = useMemo(() => {
    if (!character) return false;
    return isGm || (character.ownerId === state.me.userId && state.me.permissions.editOwnSheets);
  }, [character, isGm, state.me.permissions.editOwnSheets, state.me.userId]);

  const inventory = useMemo(
    () => (character ? state.inventory.filter((entry) => entry.characterId === character.id) : []),
    [character, state.inventory],
  );
  const totals = useMemo(() => {
    return inventory.reduce(
      (accumulator, entry) => {
        const item = state.inventory.find((candidate) => candidate.id === entry.id);
        void item;
        return accumulator;
      },
      { weight: 0, volume: 0 },
    );
  }, [inventory, state.inventory]);

  const [weights, setWeights] = useState<{ weight: number; volume: number }>({ weight: 0, volume: 0 });
  useEffect(() => {
    const next = inventory.reduce(
      (accumulator, entry) => ({
        weight: accumulator.weight + entry.weight * entry.quantity,
        volume: accumulator.volume + entry.volume * entry.quantity,
      }),
      { weight: 0, volume: 0 },
    );
    setWeights(next);
  }, [inventory]);

  void totals;

  function setField(id: string, value: SheetValue) {
    setDraft((current) => ({ ...current, [id]: value }));
  }

  async function saveCharacter() {
    if (!character) return;
    setBusy(true);
    try {
      await onCommand({ type: "character.update", characterId: character.id, patch: { data: draft, name: nameDraft, notes: notesDraft } });
    } finally {
      setBusy(false);
    }
  }

  function openBuilder() {
    const base: SheetSchema = template?.schema ?? {
      sections: [{ id: "geral", title: "Geral", fields: [{ id: "vida", label: "Vida", type: "bar", defaultValue: 10, max: 10 }] }],
    };
    setSchemaDraft(JSON.parse(JSON.stringify(base)) as SheetSchema);
    setTemplateName(template ? `${template.name} (editado)` : "Novo modelo");
    setBuilderOpen(true);
  }

  function updateSection(sectionId: string, patch: Partial<SheetSectionDef>) {
    setSchemaDraft((current) => ({
      sections: current.sections.map((section) => (section.id === sectionId ? { ...section, ...patch } : section)),
    }));
  }

  function addSection() {
    setSchemaDraft((current) => ({
      sections: [...current.sections, { id: `secao-${newId().slice(0, 6)}`, title: "Nova seção", fields: [] }],
    }));
  }

  function addField(sectionId: string) {
    setSchemaDraft((current) => ({
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? {
              ...section,
              fields: [
                ...section.fields,
                { id: `campo-${newId().slice(0, 6)}`, label: "Novo campo", type: "text" as const },
              ],
            }
          : section,
      ),
    }));
  }

  function updateField(sectionId: string, fieldId: string, patch: Partial<SheetFieldDef>) {
    setSchemaDraft((current) => ({
      sections: current.sections.map((section) =>
        section.id === sectionId
          ? { ...section, fields: section.fields.map((field) => (field.id === fieldId ? { ...field, ...patch } : field)) }
          : section,
      ),
    }));
  }

  function removeField(sectionId: string, fieldId: string) {
    setSchemaDraft((current) => ({
      sections: current.sections.map((section) =>
        section.id === sectionId ? { ...section, fields: section.fields.filter((field) => field.id !== fieldId) } : section,
      ),
    }));
  }

  function removeSection(sectionId: string) {
    setSchemaDraft((current) => ({ sections: current.sections.filter((section) => section.id !== sectionId) }));
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[150px] flex-1">
          <label className="label" htmlFor="sheet-character">
            Ficha
          </label>
          <select className="select" id="sheet-character" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">Selecionar…</option>
            {state.characters.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} {item.ownerId === state.me.userId ? "(seu)" : ""}
              </option>
            ))}
          </select>
        </div>
        {isGm && (
          <button className="btn px-2 py-1 text-xs" onClick={openBuilder}>
            {template ? "Editar modelo" : "Criar modelo"}
          </button>
        )}
      </div>

      {!character && (
        <form
          className="space-y-2 rounded-lg border border-[color:var(--color-border)] p-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            await onCommand({
              type: "character.create",
              name: String(form.get("name") ?? "Novo personagem"),
              kind: String(form.get("kind") ?? "pc"),
              templateId: String(form.get("templateId") ?? "") || null,
            });
            event.currentTarget.reset();
          }}
        >
          <p className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Criar ficha</p>
          <input className="input" name="name" placeholder="Nome do personagem" required maxLength={90} />
          <div className="grid grid-cols-2 gap-2">
            <select className="select" name="kind" defaultValue="pc">
              <option value="pc">Personagem</option>
              <option value="npc">NPC</option>
              <option value="monster">Monstro</option>
              <option value="creature">Criatura</option>
              <option value="vehicle">Veículo</option>
              <option value="organization">Organização</option>
            </select>
            <select className="select" name="templateId" defaultValue="">
              <option value="">Sem modelo</option>
              {state.templates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary w-full" disabled={busy}>
            Criar ficha
          </button>
        </form>
      )}

      {builderOpen && (
        <div className="space-y-2 rounded-lg border border-[color:var(--color-gold)] p-2">
          <p className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Construtor de fichas (mestre)</p>
          <input className="input" value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Nome do modelo" maxLength={90} />
          {schemaDraft.sections.map((section) => (
            <div key={section.id} className="rounded border border-[color:var(--color-border)] p-2">
              <div className="flex gap-2">
                <input className="input" value={section.title} onChange={(event) => updateSection(section.id, { title: event.target.value })} maxLength={80} />
                <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => removeSection(section.id)}>
                  remover seção
                </button>
              </div>
              {section.fields.map((field) => (
                <div key={field.id} className="mt-2 grid grid-cols-2 gap-2">
                  <input className="input" value={field.label} onChange={(event) => updateField(section.id, field.id, { label: event.target.value })} maxLength={80} />
                  <select
                    className="select"
                    value={field.type}
                    onChange={(event) => updateField(section.id, field.id, { type: event.target.value as SheetFieldDef["type"] })}
                  >
                    {FIELD_TYPES.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                  {field.type === "select" && (
                    <input
                      className="input col-span-2"
                      placeholder="Opções separadas por vírgula"
                      defaultValue={(field.options ?? []).join(", ")}
                      onChange={(event) =>
                        updateField(section.id, field.id, {
                          options: event.target.value
                            .split(",")
                            .map((value) => value.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  )}
                  <div className="col-span-2 flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1 text-xs">
                      <input
                        type="checkbox"
                        checked={Boolean(field.private)}
                        onChange={(event) => updateField(section.id, field.id, { private: event.target.checked })}
                      />
                      campo privado (só o dono e o mestre)
                    </label>
                    <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => removeField(section.id, field.id)}>
                      remover campo
                    </button>
                  </div>
                </div>
              ))}
              <button className="btn mt-2 px-2 py-1 text-xs" onClick={() => addField(section.id)}>
                + campo
              </button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button className="btn px-2 py-1 text-xs" onClick={addSection}>
              + seção
            </button>
            <button
              className="btn btn-primary px-2 py-1 text-xs"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onCommand({ type: "template.save", id: template?.id, name: templateName || "Novo modelo", schema: schemaDraft });
                  setBuilderOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Salvar modelo
            </button>
            <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setBuilderOpen(false)}>
              Fechar
            </button>
          </div>
          <p className="text-[11px] text-[color:var(--color-ink-soft)]">
            Modelos ficam disponíveis para novas fichas. Campos bloqueados pelo mestre não podem ser editados por jogadores.
          </p>
        </div>
      )}

      {character && (
        <>
          <div className="space-y-2 rounded-lg border border-[color:var(--color-border)] p-2">
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="label" htmlFor="sheet-name">
                  Nome
                </label>
                <input className="input" id="sheet-name" value={nameDraft} disabled={!canEdit} onChange={(event) => setNameDraft(event.target.value)} maxLength={90} />
              </div>
              <div className="w-28">
                <label className="label" htmlFor="sheet-kind">
                  Tipo
                </label>
                <select className="select" id="sheet-kind" value={character.kind} disabled>
                  <option value={character.kind}>{character.kind}</option>
                </select>
              </div>
            </div>
            <p className="text-[11px] text-[color:var(--color-ink-soft)]">
              {character.ownerId === state.me.userId ? "Ficha sua" : "Ficha de outro participante"} · {template ? `modelo: ${template.name}` : "sem modelo (campos livres)"}
            </p>
          </div>

          {template ? (
            template.schema.sections.map((section) => (
              <fieldset key={section.id} className="rounded-lg border border-[color:var(--color-border)] p-2">
                <legend className="px-1 text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">{section.title}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {section.fields.map((field) => {
                    const locked = character.lockedFields.includes(field.id) && !isGm;
                    const value = draft[field.id];
                    return (
                      <div key={field.id} className={field.type === "textarea" || field.type === "list" ? "sm:col-span-2" : ""}>
                        <label className="label" htmlFor={`field-${field.id}`}>
                          {field.label}
                          {locked && " 🔒"}
                        </label>
                        {field.type === "textarea" && (
                          <textarea
                            className="textarea"
                            id={`field-${field.id}`}
                            rows={3}
                            disabled={!canEdit || locked}
                            value={typeof value === "string" ? value : ""}
                            onChange={(event) => setField(field.id, event.target.value)}
                          />
                        )}
                        {field.type === "list" && (
                          <textarea
                            className="textarea"
                            id={`field-${field.id}`}
                            rows={3}
                            disabled={!canEdit || locked}
                            value={Array.isArray(value) ? value.join("\n") : ""}
                            onChange={(event) => setField(field.id, event.target.value.split("\n").map((item) => item.trim()).filter(Boolean))}
                            placeholder="Um item por linha"
                          />
                        )}
                        {field.type === "number" && (
                          <input
                            className="input"
                            id={`field-${field.id}`}
                            type="number"
                            disabled={!canEdit || locked}
                            value={typeof value === "number" ? value : Number(value ?? 0)}
                            onChange={(event) => setField(field.id, Number(event.target.value))}
                          />
                        )}
                        {field.type === "bar" && (
                          <div className="flex items-center gap-2">
                            <input
                              className="input"
                              id={`field-${field.id}`}
                              type="number"
                              disabled={!canEdit || locked}
                              value={typeof value === "number" ? value : Number(value ?? 0)}
                              onChange={(event) => setField(field.id, Number(event.target.value))}
                            />
                            <span className="text-xs text-[color:var(--color-ink-soft)]">/ {field.max ?? "—"}</span>
                            <div className="h-2 flex-1 overflow-hidden rounded bg-[color:var(--color-parchment-deep)]">
                              <div
                                className="h-full bg-[color:var(--color-gold)]"
                                style={{ width: `${Math.max(0, Math.min(100, ((Number(value) || 0) / (field.max || 10)) * 100))}%` }}
                              />
                            </div>
                          </div>
                        )}
                        {field.type === "checkbox" && (
                          <input
                            id={`field-${field.id}`}
                            type="checkbox"
                            disabled={!canEdit || locked}
                            checked={Boolean(value)}
                            onChange={(event) => setField(field.id, event.target.checked)}
                          />
                        )}
                        {field.type === "select" && (
                          <select
                            className="select"
                            id={`field-${field.id}`}
                            disabled={!canEdit || locked}
                            value={typeof value === "string" ? value : ""}
                            onChange={(event) => setField(field.id, event.target.value)}
                          >
                            <option value="">—</option>
                            {(field.options ?? []).map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                        )}
                        {(field.type === "text" || field.type === "image") && (
                          <input
                            className="input"
                            id={`field-${field.id}`}
                            disabled={!canEdit || locked}
                            value={typeof value === "string" ? value : ""}
                            onChange={(event) => setField(field.id, event.target.value)}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            ))
          ) : (
            <fieldset className="rounded-lg border border-[color:var(--color-border)] p-2">
              <legend className="px-1 text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">Campos livres</legend>
              {Object.entries(draft).map(([key, value]) => (
                <div key={key} className="mb-2">
                  <label className="label" htmlFor={`free-${key}`}>
                    {key}
                  </label>
                  <input
                    className="input"
                    id={`free-${key}`}
                    disabled={!canEdit}
                    value={typeof value === "string" || typeof value === "number" ? String(value) : Array.isArray(value) ? value.join(", ") : ""}
                    onChange={(event) => setField(key, event.target.value)}
                  />
                </div>
              ))}
              {canEdit && (
                <div className="flex gap-2">
                  <input className="input" value={extraKey} onChange={(event) => setExtraKey(event.target.value)} placeholder="nome do novo campo" maxLength={40} />
                  <button
                    className="btn px-2 py-1 text-xs"
                    onClick={() => {
                      const key = extraKey.trim();
                      if (!key) return;
                      setField(key, "");
                      setExtraKey("");
                    }}
                  >
                    + campo
                  </button>
                </div>
              )}
            </fieldset>
          )}

          <div>
            <label className="label" htmlFor="sheet-notes">
              Anotações
            </label>
            <textarea className="textarea" id="sheet-notes" rows={3} disabled={!canEdit} value={notesDraft} onChange={(event) => setNotesDraft(event.target.value)} />
          </div>

          {canEdit && (
            <button className="btn btn-primary w-full" disabled={busy} onClick={() => void saveCharacter()}>
              {busy ? "Salvando…" : "Salvar ficha"}
            </button>
          )}

          <div className="rounded-lg border border-[color:var(--color-border)] p-2">
            <p className="text-xs uppercase tracking-widest text-[color:var(--color-ink-soft)]">
              Inventário · peso {weights.weight.toFixed(1)} · volume {weights.volume.toFixed(1)}
            </p>
            <ul className="mt-2 space-y-1">
              {inventory.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 rounded border border-[color:var(--color-border)] px-2 py-1 text-xs">
                  <span className="min-w-0">
                    <strong>{entry.name}</strong> ×{entry.quantity}
                    <span className="block text-[color:var(--color-ink-soft)]">
                      {entry.category} · {entry.weight.toFixed(1)} kg · {entry.volume.toFixed(1)} L{entry.equipped ? " · equipado" : ""}
                    </span>
                    {entry.description && <span className="block text-[color:var(--color-ink-soft)]">{entry.description}</span>}
                  </span>
                  {canEdit && (
                    <span className="flex shrink-0 gap-1">
                      <button className="btn px-1.5 py-0.5 text-xs" onClick={() => void onCommand({ type: "inventory.update", inventoryItemId: entry.id, quantity: entry.quantity + 1 })}>
                        +
                      </button>
                      <button className="btn px-1.5 py-0.5 text-xs" onClick={() => void onCommand({ type: "inventory.update", inventoryItemId: entry.id, quantity: entry.quantity - 1 })}>
                        −
                      </button>
                      <button className="btn px-1.5 py-0.5 text-xs" onClick={() => void onCommand({ type: "inventory.update", inventoryItemId: entry.id, equipped: !entry.equipped })}>
                        {entry.equipped ? "desequipar" : "equipar"}
                      </button>
                      <button className="btn btn-ghost px-1.5 py-0.5 text-xs" onClick={() => void onCommand({ type: "inventory.remove", inventoryItemId: entry.id })}>
                        remover
                      </button>
                    </span>
                  )}
                </li>
              ))}
              {inventory.length === 0 && <p className="text-xs text-[color:var(--color-ink-soft)]">Inventário vazio.</p>}
            </ul>
            {canEdit && (
              <form
                className="mt-2 grid grid-cols-2 gap-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  await onCommand({
                    type: "inventory.add",
                    characterId: character.id,
                    name: String(form.get("itemName") ?? "Item"),
                    quantity: Number(form.get("quantity") ?? 1),
                    weight: Number(form.get("weight") ?? 0),
                    volume: Number(form.get("volume") ?? 0),
                    category: String(form.get("category") ?? "misc"),
                  });
                  event.currentTarget.reset();
                }}
              >
                <input className="input" name="itemName" placeholder="Item" required maxLength={90} />
                <input className="input" name="category" placeholder="Categoria" maxLength={40} />
                <input className="input" name="quantity" type="number" min={1} defaultValue={1} placeholder="Qtd." />
                <input className="input" name="weight" type="number" step="0.1" min={0} defaultValue={0} placeholder="Peso (kg)" />
                <input className="input" name="volume" type="number" step="0.1" min={0} defaultValue={0} placeholder="Volume (L)" />
                <button className="btn col-span-2" disabled={busy}>
                  Adicionar item
                </button>
              </form>
            )}
          </div>
        </>
      )}
    </div>
  );
}
