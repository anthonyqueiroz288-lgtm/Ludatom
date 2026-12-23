/** Curated starter content: RPG systems with sheet schemas and a real map library. */
import type { FogState, MapLayerDef, MapSettings, MapShape, SheetFieldDef, SheetSchema } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* RPG systems                                                         */
/* ------------------------------------------------------------------ */

function field(id: string, label: string, type: SheetFieldDef["type"], extra: Partial<SheetFieldDef> = {}): SheetFieldDef {
  return { id, label, type, ...extra };
}

const identitySection = {
  id: "identity",
  title: "Identidade",
  fields: [
    field("concept", "Conceito", "text"),
    field("age", "Idade", "number"),
    field("occupation", "Ocupação / Classe", "text"),
    field("origin", "Origem", "text"),
    field("portrait", "Retrato", "image"),
  ],
};

const ultimosDiasSchema: SheetSchema = {
  sections: [
    identitySection,
    {
      id: "attributes",
      title: "Atributos",
      fields: [
        field("forca", "Força", "number", { defaultValue: 1 }),
        field("agilidade", "Agilidade", "number", { defaultValue: 1 }),
        field("vigor", "Vigor", "number", { defaultValue: 1 }),
        field("intelecto", "Intelecto", "number", { defaultValue: 1 }),
        field("percepcao", "Percepção", "number", { defaultValue: 1 }),
        field("presenca", "Presença", "number", { defaultValue: 1 }),
      ],
    },
    {
      id: "resources",
      title: "Recursos",
      fields: [
        field("vida", "Vida", "bar", { defaultValue: 10, max: 10 }),
        field("folego", "Fôlego", "bar", { defaultValue: 6, max: 6 }),
        field("sanidade", "Sanidade", "bar", { defaultValue: 8, max: 8 }),
        field("fome", "Fome", "bar", { defaultValue: 0, max: 10, hint: "0 saciado — 10 faminto" }),
        field("sede", "Sede", "bar", { defaultValue: 0, max: 10, hint: "0 hidratado — 10 desidratado" }),
        field("sono", "Sono", "bar", { defaultValue: 0, max: 10 }),
      ],
    },
    {
      id: "skills",
      title: "Perícias e condições",
      fields: [
        field("skills", "Perícias", "list"),
        field("conditions", "Condições atuais", "textarea"),
        field("injuries", "Ferimentos e infecções", "textarea"),
        field("background", "História", "textarea"),
      ],
    },
  ],
};

const fantasiaSchema: SheetSchema = {
  sections: [
    identitySection,
    {
      id: "attributes",
      title: "Atributos",
      fields: [
        field("forca", "Força", "number", { defaultValue: 10 }),
        field("destreza", "Destreza", "number", { defaultValue: 10 }),
        field("constituicao", "Constituição", "number", { defaultValue: 10 }),
        field("inteligencia", "Inteligência", "number", { defaultValue: 10 }),
        field("sabedoria", "Sabedoria", "number", { defaultValue: 10 }),
        field("carisma", "Carisma", "number", { defaultValue: 10 }),
      ],
    },
    {
      id: "combat",
      title: "Combate",
      fields: [
        field("nivel", "Nível", "number", { defaultValue: 1 }),
        field("vida", "Pontos de vida", "bar", { defaultValue: 12, max: 12 }),
        field("ca", "Classe de armadura", "number", { defaultValue: 12 }),
        field("iniciativa", "Iniciativa", "number", { defaultValue: 0 }),
        field("deslocamento", "Deslocamento", "text", { defaultValue: "9m" }),
      ],
    },
    {
      id: "magic",
      title: "Magia e habilidades",
      fields: [
        field("mana", "Pontos de magia", "bar", { defaultValue: 5, max: 5 }),
        field("spells", "Magias / habilidades", "list"),
        field("features", "Traços de classe", "textarea"),
        field("equipment", "Equipamento", "textarea"),
      ],
    },
  ],
};

const horrorSchema: SheetSchema = {
  sections: [
    identitySection,
    {
      id: "mind",
      title: "Mente",
      fields: [
        field("sanidade", "Sanidade", "bar", { defaultValue: 10, max: 10 }),
        field("estabilidade", "Estabilidade", "bar", { defaultValue: 8, max: 8 }),
        field("traumas", "Traumas", "list"),
        field("forbidden", "Conhecimento proibido", "textarea"),
      ],
    },
    {
      id: "skills",
      title: "Perícias",
      fields: [
        field("investigacao", "Investigação", "number", { defaultValue: 25 }),
        field("ocultismo", "Ocultismo", "number", { defaultValue: 10 }),
        field("persuasao", "Persuasão", "number", { defaultValue: 20 }),
        field("furtividade", "Furtividade", "number", { defaultValue: 20 }),
        field("luta", "Luta", "number", { defaultValue: 25 }),
        field("notes", "Anotações", "textarea"),
      ],
    },
  ],
};

const cyberpunkSchema: SheetSchema = {
  sections: [
    identitySection,
    {
      id: "sheet",
      title: "Dados",
      fields: [
        field("humanidade", "Humanidade", "bar", { defaultValue: 10, max: 10 }),
        field("vida", "Vida", "bar", { defaultValue: 15, max: 15 }),
        field("creditos", "Créditos", "number", { defaultValue: 0 }),
        field("implantes", "Implantes", "list"),
        field("armas", "Armas", "textarea"),
        field("contatos", "Contatos", "textarea"),
      ],
    },
  ],
};

const investigationSchema: SheetSchema = {
  sections: [
    identitySection,
    {
      id: "sheet",
      title: "Investigação",
      fields: [
        field("vida", "Vida", "bar", { defaultValue: 10, max: 10 }),
        field("clues", "Pistas reunidas", "list"),
        field("contacts", "Contatos", "textarea"),
        field("theories", "Teorias", "textarea"),
        field("notes", "Anotações", "textarea"),
      ],
    },
  ],
};

const genericSchema: SheetSchema = {
  sections: [
    identitySection,
    {
      id: "sheet",
      title: "Ficha",
      fields: [
        field("vida", "Vida", "bar", { defaultValue: 10, max: 10 }),
        field("attributes", "Atributos", "textarea"),
        field("abilities", "Habilidades", "list"),
        field("inventory", "Equipamento", "textarea"),
        field("notes", "Anotações", "textarea"),
      ],
    },
  ],
};

export const SEED_SYSTEMS = [
  {
    slug: "ultimos-dias",
    name: "Últimos Dias",
    description: "Sobrevivência e apocalipse zumbi. Fome, sede, sono, infecções e sanidade como recursos centrais.",
    diceStyle: "ultimos-dias",
    defaultSheetSchema: ultimosDiasSchema,
  },
  {
    slug: "fantasia-medieval",
    name: "Fantasia Medieval (genérico)",
    description: "Aventuras em masmorras e reinos. Compatível com qualquer sistema de fantasia baseado em d20.",
    diceStyle: "classic",
    defaultSheetSchema: fantasiaSchema,
  },
  {
    slug: "horror-cosmico",
    name: "Horror Cósmico",
    description: "Investigação e terror. Sanidade e conhecimento proibido em primeiro plano.",
    diceStyle: "classic",
    defaultSheetSchema: horrorSchema,
  },
  {
    slug: "cyberpunk",
    name: "Cyberpunk",
    description: "Futuro distópico, implantes e humanidade em risco.",
    diceStyle: "classic",
    defaultSheetSchema: cyberpunkSchema,
  },
  {
    slug: "investigacao",
    name: "Investigação / Mistério",
    description: "Pistas, contatos e teorias. Ideal para mesas focadas em dedução.",
    diceStyle: "classic",
    defaultSheetSchema: investigationSchema,
  },
  {
    slug: "sistema-proprio",
    name: "Sistema próprio",
    description: "Ficha mínima para qualquer regra caseira. Personalize todos os campos.",
    diceStyle: "classic",
    defaultSheetSchema: genericSchema,
  },
] as const;

/* ------------------------------------------------------------------ */
/* Map library                                                         */
/* ------------------------------------------------------------------ */

export function baseLayers(): MapLayerDef[] {
  const defs: Array<[MapLayerDef["kind"], string]> = [
    ["background", "Fundo"],
    ["terrain", "Terreno"],
    ["walls", "Paredes"],
    ["objects", "Objetos"],
    ["tokens", "Tokens"],
    ["lighting", "Iluminação"],
    ["gm", "Secreto (Mestre)"],
    ["notes", "Anotações"],
  ];
  return defs.map(([kind, name]) => ({ id: `layer-${kind}`, name, kind, visible: kind !== "gm", locked: false, opacity: 1 }));
}

function wallSeg(id: string, x1: number, y1: number, x2: number, y2: number): MapShape {
  return { id, kind: "wall", layer: "walls", points: [[x1, y1], [x2, y2]], color: "#e8dcc0", stroke: 4, blocksLight: true, blocksMove: true };
}

/** Builds the four sides of a rectangular room, inserting door shapes where requested. */
function roomWalls(prefix: string, x: number, y: number, w: number, h: number, doors: Array<{ side: "n" | "s" | "w" | "e"; at: number; secret?: boolean }>): MapShape[] {
  const shapes: MapShape[] = [];
  let counter = 0;
  const sides: Array<{ side: "n" | "s" | "w" | "e"; from: [number, number]; to: [number, number] }> = [
    { side: "n", from: [x, y], to: [x + w, y] },
    { side: "s", from: [x, y + h], to: [x + w, y + h] },
    { side: "w", from: [x, y], to: [x, y + h] },
    { side: "e", from: [x + w, y], to: [x + w, y + h] },
  ];
  for (const { side, from, to } of sides) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const ux = (to[0] - from[0]) / length;
    const uy = (to[1] - from[1]) / length;
    const cuts = doors
      .filter((d) => d.side === side)
      .map((d) => ({ start: Math.max(0, d.at - 0.5), end: Math.min(length, d.at + 0.5), secret: Boolean(d.secret) }))
      .sort((a, b) => a.start - b.start);
    let cursor = 0;
    for (const cut of cuts) {
      if (cut.start > cursor + 0.05) {
        shapes.push(wallSeg(`${prefix}-w${counter++}`, from[0] + ux * cursor, from[1] + uy * cursor, from[0] + ux * cut.start, from[1] + uy * cut.start));
      }
      shapes.push({
        id: `${prefix}-d${counter++}`,
        kind: cut.secret ? "secretDoor" : "door",
        layer: "walls",
        points: [
          [from[0] + ux * cut.start, from[1] + uy * cut.start],
          [from[0] + ux * cut.end, from[1] + uy * cut.end],
        ],
        open: false,
        secret: cut.secret,
        color: cut.secret ? "#8a6f3d" : "#c98f3d",
        label: cut.secret ? "Passagem secreta" : "Porta",
      });
      cursor = cut.end;
    }
    if (cursor < length - 0.05) shapes.push(wallSeg(`${prefix}-w${counter++}`, from[0] + ux * cursor, from[1] + uy * cursor, to[0], to[1]));
  }
  return shapes;
}

function light(id: string, x: number, y: number, radius: number, intensity = 0.9, flicker = true): MapShape {
  return { id, kind: "light", layer: "lighting", x, y, radius, intensity, flicker, color: "#ffb347", label: "Tocha" };
}

function objectRect(id: string, x: number, y: number, w: number, h: number, label: string, color = "#6b4f2a"): MapShape {
  return { id, kind: "object", layer: "objects", x, y, w, h, label, fill: color, color: "#2b2118", blocksMove: true, blocksLight: true };
}

const squareSettings = (backgroundUrl: string): MapSettings => ({
  gridType: "square",
  gridSize: 64,
  showGrid: true,
  backgroundUrl,
  backgroundColor: "#15120e",
  wallsBlockMovement: false,
  diagonalCost: 1,
});

const fogOff: FogState = { enabled: false, mode: "manual", revealed: [], shared: true };

export interface LibraryMapSeed {
  name: string;
  description: string;
  category: string;
  tags: string[];
  width: number;
  height: number;
  settings: MapSettings;
  shapes: MapShape[];
  license: string;
  authorName: string;
}

export const LIBRARY_MAPS: LibraryMapSeed[] = [
  {
    name: "Masmorra do Juramento Perdido",
    description: "Salão central com pilares, duas câmaras laterais e uma passagem secreta para o tesouro. Iluminação por tochas e escuridão total nos corredores.",
    category: "dungeons",
    tags: ["masmorra", "fantasia", "medieval", "cripta"],
    width: 32,
    height: 22,
    settings: squareSettings("/maps/dungeon.jpg"),
    license: "CC-BY-4.0 — LUDATOM",
    authorName: "Equipe LUDATOM",
    shapes: [
      ...roomWalls("hall", 4, 4, 12, 10, [
        { side: "e", at: 4 },
        { side: "s", at: 6 },
        { side: "w", at: 8, secret: true },
      ]),
      ...roomWalls("east", 18, 3, 10, 8, [{ side: "w", at: 4 }]),
      ...roomWalls("south", 5, 16, 11, 5, [{ side: "n", at: 6 }]),
      objectRect("pillar-1", 8, 6, 1, 1, "Pilar"),
      objectRect("pillar-2", 11, 6, 1, 1, "Pilar"),
      objectRect("pillar-3", 8, 11, 1, 1, "Pilar"),
      objectRect("pillar-4", 11, 11, 1, 1, "Pilar"),
      objectRect("altar", 9.5, 8, 2, 2, "Altar quebrado", "#5b4632"),
      objectRect("table-east", 21, 5, 3, 1.5, "Mesa de estudo"),
      objectRect("chest", 24, 9, 1, 1, "Baú", "#7a5c2e"),
      objectRect("crate-1", 6, 17, 1, 1, "Caixote"),
      objectRect("crate-2", 7.5, 17, 1, 1, "Caixote"),
      light("torch-1", 5, 5, 7, 0.9),
      light("torch-2", 15, 5, 7, 0.9),
      light("torch-3", 5, 13, 7, 0.8),
      light("torch-4", 19, 4, 6, 0.8),
      light("torch-5", 26, 5, 6, 0.7, false),
      { id: "secret-area", kind: "area", layer: "gm", x: 0, y: 0, w: 3, h: 22, areaKind: "note", label: "Corredor secreto — o mestre decide quando revelar" },
      { id: "terrain-water", kind: "terrain", layer: "terrain", x: 12, y: 16, w: 4, h: 3, fill: "rgba(60,110,140,0.45)", label: "Água parada (terreno difícil)" },
      { id: "gm-note", kind: "text", layer: "gm", x: 20, y: 12, label: "O baú está amaldiçoado: teste de Vontade CD 14." },
    ],
  },
  {
    name: "Rua do Silêncio",
    description: "Rua urbana pós-apocalíptica com farmácia saqueada, ônibus queimado e barricadas. Ideal para Últimos Dias.",
    category: "pos-apocaliptico",
    tags: ["zumbi", "sobrevivencia", "urbano", "ultimos-dias"],
    width: 32,
    height: 22,
    settings: squareSettings("/maps/street.jpg"),
    license: "CC-BY-4.0 — LUDATOM",
    authorName: "Equipe LUDATOM",
    shapes: [
      ...roomWalls("pharmacy", 3, 3, 9, 7, [{ side: "e", at: 4 }, { side: "s", at: 4 }]),
      ...roomWalls("apartment", 21, 3, 8, 7, [{ side: "s", at: 4 }, { side: "e", at: 3, secret: true }]),
      objectRect("shelf-1", 5, 5, 2, 1, "Prateleira", "#4b4f52"),
      objectRect("shelf-2", 5, 7, 2, 1, "Prateleira", "#4b4f52"),
      objectRect("counter", 8.5, 7.5, 3, 1, "Balcão", "#3f4346"),
      objectRect("bus", 9, 13, 7, 3, "Ônibus queimado", "#5b4a3a"),
      objectRect("car-1", 19, 12, 2, 4, "Carro abandonado", "#4a4f55"),
      objectRect("car-2", 23, 15, 4, 2, "Carro abandonado", "#565b60"),
      objectRect("barricade-1", 4, 12, 3, 1, "Barricada", "#6d6357"),
      objectRect("barricade-2", 26, 19, 3, 1, "Barricada", "#6d6357"),
      { id: "terrain-rubble", kind: "terrain", layer: "terrain", x: 14, y: 5, w: 5, h: 4, fill: "rgba(120,110,95,0.35)", blocksMove: false, label: "Entulho (terreno difícil)" },
      { id: "terrain-hazard", kind: "terrain", layer: "terrain", x: 17, y: 16, w: 3, h: 3, fill: "rgba(140,60,40,0.35)", label: "Vazamento tóxico" },
      light("streetlight-1", 8, 11, 8, 0.5, true),
      light("streetlight-2", 25, 12, 8, 0.35, true),
      light("flashlight", 6, 4.5, 5, 0.8, false),
      { id: "spawn-note", kind: "text", layer: "gm", x: 16, y: 20, label: "Horda entra pela direita no round 3." },
    ],
  },
  {
    name: "Clareira da Encruzilhada",
    description: "Clareira na floresta com poço, ponte de tronco e trilha. Boa para emboscadas e viagem.",
    category: "floresta",
    tags: ["floresta", "viagem", "fantasia", "externo"],
    width: 28,
    height: 20,
    settings: squareSettings("/maps/forest.jpg"),
    license: "CC-BY-4.0 — LUDATOM",
    authorName: "Equipe LUDATOM",
    shapes: [
      objectRect("well", 12, 8, 2, 2, "Poço de pedra", "#6f6a60"),
      objectRect("log-bridge", 18, 13, 5, 1, "Tronco sobre o riacho", "#5a4326"),
      objectRect("tree-1", 4, 4, 2, 2, "Árvore densa", "#2f4a2b"),
      objectRect("tree-2", 22, 4, 2, 2, "Árvore densa", "#2f4a2b"),
      objectRect("tree-3", 6, 14, 2, 2, "Árvore densa", "#2f4a2b"),
      objectRect("tree-4", 23, 15, 2, 2, "Árvore densa", "#2f4a2b"),
      objectRect("boulder", 9, 6, 1.5, 1.5, "Rocha", "#6b675f"),
      { id: "terrain-stream", kind: "terrain", layer: "terrain", x: 16, y: 4, w: 3, h: 14, fill: "rgba(70,120,150,0.45)", label: "Riacho" },
      { id: "terrain-path", kind: "terrain", layer: "terrain", x: 0, y: 9, w: 28, h: 2, fill: "rgba(150,125,85,0.3)", label: "Trilha de terra" },
      light("campfire", 13, 11, 6, 0.9, true),
      { id: "gm-note-forest", kind: "text", layer: "gm", x: 2, y: 18, label: "Emboscada de goblins ao final da trilha." },
    ],
  },
  {
    name: "Taverna do Corvo Dourado",
    description: "Interior de taverna com salão, bar, lareira e despensa. Perfeito para o início de qualquer campanha.",
    category: "interior",
    tags: ["taverna", "interior", "cidade", "fantasia"],
    width: 22,
    height: 16,
    settings: squareSettings("/maps/tavern.jpg"),
    license: "CC-BY-4.0 — LUDATOM",
    authorName: "Equipe LUDATOM",
    shapes: [
      ...roomWalls("tavern", 2, 2, 17, 11, [{ side: "s", at: 6 }, { side: "e", at: 8 }, { side: "n", at: 3 }]),
      ...roomWalls("pantry", 14, 3, 4, 3, [{ side: "w", at: 1.5 }]),
      objectRect("counter", 4, 4, 8, 1, "Balcão do bar", "#5b4025"),
      objectRect("table-1", 6, 8, 3, 1.5, "Mesa"),
      objectRect("table-2", 11, 8, 3, 1.5, "Mesa"),
      objectRect("table-3", 6, 11, 3, 1.5, "Mesa"),
      objectRect("hearth", 16, 10, 2, 2, "Lareira", "#5a4a3a"),
      objectRect("barrel-1", 4.5, 6, 1, 1, "Barril", "#6a4a26"),
      objectRect("barrel-2", 5.6, 6, 1, 1, "Barril", "#6a4a26"),
      objectRect("stairs", 17, 3, 2, 3, "Escada para o andar superior", "#4f4032"),
      light("hearth-light", 17, 11, 7, 1, true),
      light("candle-1", 7, 8.5, 4, 0.6, true),
      light("candle-2", 12, 8.5, 4, 0.6, true),
      light("lantern", 3.5, 3, 5, 0.7, false),
      { id: "gm-note-tavern", kind: "text", layer: "gm", x: 15, y: 4, label: "Na despensa: alçapão para o porão (mapa próprio)." },
      { id: "secret-room", kind: "area", layer: "gm", x: 19, y: 12, w: 2, h: 1, areaKind: "note", label: "Contrabando atrás do barril" },
    ],
  },
];

export const SEED_ASSETS = [
  { kind: "map" as const, name: "Masmorra do Juramento Perdido", description: "Mapa de masmorra com salões e passagem secreta.", url: "/maps/dungeon.jpg", category: "dungeons", tags: ["masmorra", "fantasia"] },
  { kind: "map" as const, name: "Rua do Silêncio", description: "Rua urbana pós-apocalíptica com barricadas e ônibus queimado.", url: "/maps/street.jpg", category: "pos-apocaliptico", tags: ["zumbi", "urbano"] },
  { kind: "map" as const, name: "Clareira da Encruzilhada", description: "Clareira na floresta com riacho e ponte de tronco.", url: "/maps/forest.jpg", category: "floresta", tags: ["floresta", "externo"] },
  { kind: "map" as const, name: "Taverna do Corvo Dourado", description: "Taverna medieval com salão, bar e lareira.", url: "/maps/tavern.jpg", category: "interior", tags: ["taverna", "interior"] },
  { kind: "token" as const, name: "Zumbi", description: "Token de zumbi para hordas e encontros.", url: "/tokens/zombie.png", category: "monstros", tags: ["zumbi", "inimigo"] },
  { kind: "token" as const, name: "Sobrevivente encapuzado", description: "Token de personagem jogador.", url: "/tokens/adventurer.png", category: "personagens", tags: ["jogador", "aliado"] },
  { kind: "token" as const, name: "Lobo atroz", description: "Token de fera para encontros selvagens.", url: "/tokens/wolf.png", category: "monstros", tags: ["fera", "inimigo"] },
  { kind: "illustration" as const, name: "Mesa do Ludatom", description: "Ilustração de capa para campanhas e perfis.", url: "/images/hero.jpg", category: "capas", tags: ["capa", "mesa"] },
];
