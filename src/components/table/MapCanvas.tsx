"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cellCenter, cellKey, hexCornerPoints, parseCellKey } from "@/lib/vtt/grid";
import { segmentsForShapes, visibilityPolygon } from "@/lib/vtt/vision";
import type { TableState, TokenSummary } from "@/lib/tableTypes";
import type { MapShape } from "@/lib/types";
import { newId } from "@/lib/utils";

export type CanvasTool = "select" | "wall" | "door" | "secretDoor" | "window" | "light" | "object" | "terrain" | "text" | "reveal" | "hide" | "erase" | "measure";

interface MapCanvasProps {
  state: TableState;
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  onCommand: (command: Record<string, unknown>, optimistic?: () => void) => Promise<unknown>;
  tool: CanvasTool;
  showGmLayer: boolean;
  playerPreview: boolean;
}

interface ViewState {
  panX: number;
  panY: number;
  scale: number;
}

const IMAGE_CACHE = new Map<string, HTMLImageElement>();

function loadImage(url: string, onLoad: () => void): HTMLImageElement | null {
  if (!url) return null;
  const cached = IMAGE_CACHE.get(url);
  if (cached) return cached.complete ? cached : null;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = onLoad;
  image.src = url;
  IMAGE_CACHE.set(url, image);
  return null;
}

export default function MapCanvas({ state, selectedIds, onSelect, onCommand, tool, showGmLayer, playerPreview }: MapCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [view, setView] = useState<ViewState>({ panX: 0, panY: 0, scale: 48 });
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [draft, setDraft] = useState<{ start: [number, number]; end: [number, number] } | null>(null);
  const [fogRect, setFogRect] = useState<{ start: [number, number]; end: [number, number] } | null>(null);
  const dragRef = useRef<{ tokenId: string; offset: [number, number]; moved: boolean } | null>(null);
  const panRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  const [localTokens, setLocalTokens] = useState<Record<string, [number, number]>>({});
  const viewRef = useRef(view);
  viewRef.current = view;

  const isGm = state.me.role === "gm";
  const canEdit = isGm || state.me.permissions.drawMaps;
  const activeMap = useMemo(
    () => state.maps.find((map) => map.id === state.campaign.activeMapId) ?? state.maps[0] ?? null,
    [state.maps, state.campaign.activeMapId],
  );
  const mapTokens = useMemo(() => (activeMap ? state.tokens.filter((token) => token.mapId === activeMap.id) : []), [state.tokens, activeMap]);
  const gridType = activeMap?.settings.gridType ?? "square";
  const gridSize = activeMap?.settings.gridSize ?? 70;
  const snapEnabled = state.campaign.settings.table.gridSnap;

  /* ----------------------------- helpers ----------------------------- */

  const worldToScreen = useCallback((wx: number, wy: number) => {
    const current = viewRef.current;
    return { x: wx * current.scale + current.panX, y: wy * current.scale + current.panY };
  }, []);

  const screenToWorld = useCallback((sx: number, sy: number) => {
    const current = viewRef.current;
    return { x: (sx - current.panX) / current.scale, y: (sy - current.panY) / current.scale };
  }, []);

  const snapPoint = useCallback(
    (wx: number, wy: number, snap: boolean): [number, number] => {
      if (!snap || gridType === "none") return [wx, wy];
      if (gridType === "hex") {
        const center = cellCenter(
          { col: Math.round(wx), row: Math.round((wy * Math.sqrt(3)) / (1.5 * 1)) },
          "hex",
          1,
        );
        void center;
      }
      return [Math.floor(wx) + 0.5, Math.floor(wy) + 0.5];
    },
    [gridType],
  );

  /* --------------------------- sizing & view -------------------------- */

  useEffect(() => {
    if (!wrapRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setSize({ width: Math.max(320, entry.contentRect.width), height: Math.max(320, entry.contentRect.height) });
    });
    observer.observe(wrapRef.current);
    return () => observer.disconnect();
  }, []);

  const fitToMap = useCallback(() => {
    if (!activeMap) return;
    const padding = 24;
    const scale = Math.min((size.width - padding * 2) / activeMap.width, (size.height - padding * 2) / activeMap.height);
    const safeScale = Math.max(12, Math.min(160, scale));
    setView({
      scale: safeScale,
      panX: (size.width - activeMap.width * safeScale) / 2,
      panY: (size.height - activeMap.height * safeScale) / 2,
    });
  }, [activeMap, size.width, size.height]);

  useEffect(() => {
    fitToMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMap?.id, size.width, size.height]);

  /* ------------------------------ drawing ----------------------------- */

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeMap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.floor(size.width * dpr) || canvas.height !== Math.floor(size.height * dpr)) {
      canvas.width = Math.floor(size.width * dpr);
      canvas.height = Math.floor(size.height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.fillStyle = "rgba(10,8,6,0.55)";
    ctx.fillRect(0, 0, size.width, size.height);

    const scale = view.scale;
    const panX = view.panX;
    const panY = view.panY;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * panX, dpr * panY);

    const settings = activeMap.settings;
    const layers = new Map(activeMap.layers.map((layer) => [layer.kind, layer]));
    const layerVisible = (kind: string) => {
      const layer = layers.get(kind as never);
      if (!layer) return true;
      if (kind === "gm" && !(showGmLayer && isGm)) return false;
      return layer.visible || (kind === "gm" && showGmLayer && isGm);
    };

    // Background
    ctx.fillStyle = settings.backgroundColor ?? "#1b1712";
    ctx.fillRect(0, 0, activeMap.width, activeMap.height);
    if (settings.backgroundUrl) {
      const backgroundImage = loadImage(settings.backgroundUrl, () => draw());
      if (backgroundImage) ctx.drawImage(backgroundImage, 0, 0, activeMap.width, activeMap.height);
    }

    // Grid
    if (settings.showGrid) {
      ctx.lineWidth = 1 / scale;
      ctx.strokeStyle = "rgba(230,214,180,0.16)";
      if (gridType === "hex") {
        for (let row = 0; row < activeMap.height + 1; row += 1) {
          for (let col = 0; col < activeMap.width + 1; col += 1) {
            const center = cellCenter({ col, row }, "hex", 1);
            const corners = hexCornerPoints(center, 1);
            ctx.beginPath();
            corners.forEach(([px, py], index) => (index === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
            ctx.closePath();
            ctx.stroke();
          }
        }
      } else {
        for (let col = 0; col <= activeMap.width; col += 1) {
          ctx.beginPath();
          ctx.moveTo(col, 0);
          ctx.lineTo(col, activeMap.height);
          ctx.stroke();
        }
        for (let row = 0; row <= activeMap.height; row += 1) {
          ctx.beginPath();
          ctx.moveTo(0, row);
          ctx.lineTo(activeMap.width, row);
          ctx.stroke();
        }
      }
    }

    // Shapes by layer order
    const order = ["terrain", "walls", "objects", "notes", "gm"];
    for (const layerKind of order) {
      if (!layerVisible(layerKind)) continue;
      for (const shape of activeMap.shapes) {
        if (shape.layer !== layerKind) continue;
        const opacity = layers.get(layerKind as never)?.opacity ?? 1;
        ctx.globalAlpha = layerKind === "gm" ? 0.5 * opacity : opacity;
        drawShape(ctx, shape, scale);
      }
    }
    ctx.globalAlpha = 1;

    // Fog of war + vision + lights
    const viewerTokens = getViewerTokens(state, mapTokens, isGm, playerPreview);
    const occluders = segmentsForShapes(activeMap.shapes, { forLight: true });
    const polygons: Array<{ token: TokenSummary; polygon: [number, number][]; radius: number }> = [];
    for (const token of viewerTokens) {
      const position = localTokens[token.id] ?? [token.x, token.y];
      const radius = Math.max(0, token.vision.enabled ? token.vision.radius : 0) + Math.max(0, token.vision.darkvision);
      if (radius <= 0) continue;
      polygons.push({ token, polygon: visibilityPolygon(position, radius, occluders), radius });
    }

    const fogActive = activeMap.fog.enabled && (!isGm || playerPreview);
    if (fogActive || (!isGm && polygons.length > 0)) {
      const fogCanvas = fogCanvasRef.current ?? document.createElement("canvas");
      fogCanvasRef.current = fogCanvas;
      if (fogCanvas.width !== canvas.width || fogCanvas.height !== canvas.height) {
        fogCanvas.width = canvas.width;
        fogCanvas.height = canvas.height;
      }
      const fctx = fogCanvas.getContext("2d");
      if (fctx) {
        fctx.setTransform(1, 0, 0, 1, 0, 0);
        fctx.clearRect(0, 0, fogCanvas.width, fogCanvas.height);
        fctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * panX, dpr * panY);
        // Darkness over the whole map
        fctx.fillStyle = "rgba(4,4,8,0.93)";
        fctx.fillRect(-2, -2, activeMap.width + 4, activeMap.height + 4);
        // Permanently discovered cells are dimly visible
        fctx.globalCompositeOperation = "destination-out";
        fctx.fillStyle = "rgba(0,0,0,0.55)";
        for (const key of activeMap.fog.revealed) {
          const cell = parseCellKey(key);
          if (gridType === "hex") {
            const center = cellCenter(cell, "hex", 1);
            for (const [px, py] of hexCornerPoints(center, 1)) {
              void px;
              void py;
            }
            fctx.beginPath();
            const corners = hexCornerPoints(center, 1);
            corners.forEach(([px, py], index) => (index === 0 ? fctx.moveTo(px, py) : fctx.lineTo(px, py)));
            fctx.closePath();
            fctx.fill();
          } else {
            fctx.fillRect(cell.col, cell.row, 1, 1);
          }
        }
        // Currently visible areas are fully revealed
        fctx.fillStyle = "rgba(0,0,0,1)";
        for (const { polygon } of polygons) {
          if (polygon.length < 3) continue;
          fctx.beginPath();
          polygon.forEach(([px, py], index) => (index === 0 ? fctx.moveTo(px, py) : fctx.lineTo(px, py)));
          fctx.closePath();
          fctx.fill();
        }
        fctx.globalCompositeOperation = "source-over";
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(fogCanvas, 0, 0);
        ctx.restore();
      }
    }

    // Lights (drawn with additive blending, clipped by occluders)
    if (layerVisible("lighting")) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const shape of activeMap.shapes) {
        if (shape.kind !== "light" || shape.x === undefined || shape.y === undefined) continue;
        const radius = shape.radius ?? 6;
        const intensity = shape.intensity ?? 0.8;
        const polygon = visibilityPolygon([shape.x, shape.y], radius, segmentsForShapes(activeMap.shapes, { forLight: true }));
        if (polygon.length < 3) continue;
        const gradient = ctx.createRadialGradient(shape.x, shape.y, 0, shape.x, shape.y, radius);
        gradient.addColorStop(0, `rgba(255,196,110,${0.42 * intensity})`);
        gradient.addColorStop(0.55, `rgba(255,170,80,${0.16 * intensity})`);
        gradient.addColorStop(1, "rgba(255,150,60,0)");
        ctx.fillStyle = gradient;
        ctx.beginPath();
        polygon.forEach(([px, py], index) => (index === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Tokens
    for (const token of mapTokens) {
      const position = localTokens[token.id] ?? [token.x, token.y];
      const radius = (token.size * 1) / 2;
      const [tx, ty] = position;
      const selected = selectedIds.includes(token.id);
      ctx.save();
      ctx.beginPath();
      ctx.arc(tx, ty, radius * 0.98, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = token.color || "#c9a227";
      ctx.fill();
      if (token.imageUrl) {
        const image = loadImage(token.imageUrl, () => draw());
        if (image) {
          ctx.save();
          ctx.clip();
          ctx.drawImage(image, tx - radius, ty - radius, radius * 2, radius * 2);
          ctx.restore();
        }
      }
      ctx.lineWidth = selected ? 0.09 : 0.05;
      ctx.strokeStyle = selected ? "#f3e2a8" : "rgba(20,14,8,0.85)";
      ctx.stroke();
      if (!token.imageUrl) {
        ctx.fillStyle = "#1b1409";
        ctx.font = `600 ${radius * 0.75}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(token.name.slice(0, 2).toUpperCase(), tx, ty + radius * 0.04);
      }
      // HP bar
      if (token.bars.maxHp && token.bars.maxHp > 0) {
        const ratio = Math.max(0, Math.min(1, (token.bars.hp ?? 0) / token.bars.maxHp));
        ctx.fillStyle = "rgba(0,0,0,0.65)";
        ctx.fillRect(tx - radius, ty - radius - 0.22, radius * 2, 0.14);
        ctx.fillStyle = ratio > 0.5 ? "#5aa469" : ratio > 0.25 ? "#d9a441" : "#c0503a";
        ctx.fillRect(tx - radius, ty - radius - 0.22, radius * 2 * ratio, 0.14);
      }
      // Conditions
      if (token.conditions.length > 0) {
        ctx.fillStyle = "#e8d7a8";
        ctx.font = `500 ${radius * 0.5}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(`${token.conditions.length}✦`, tx, ty + radius + 0.38);
      }
      // Labels
      ctx.font = `600 ${Math.max(0.28, radius * 0.42)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = 0.08;
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.strokeText(token.name, tx, ty + radius + 0.28);
      ctx.fillStyle = token.hiddenFromPlayers && isGm ? "#b9a3ff" : "#f4ecd8";
      ctx.fillText(token.name, tx, ty + radius + 0.28);
      if (token.hiddenFromPlayers && isGm) {
        ctx.setLineDash([0.12, 0.12]);
        ctx.strokeStyle = "rgba(185,163,255,0.8)";
        ctx.beginPath();
        ctx.arc(tx, ty, radius + 0.06, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // Draft shapes / fog rectangles / measurement
    if (draft) {
      ctx.save();
      ctx.strokeStyle = "#f0d68a";
      ctx.lineWidth = 2 / scale;
      ctx.setLineDash([8 / scale, 6 / scale]);
      ctx.beginPath();
      ctx.moveTo(draft.start[0], draft.start[1]);
      ctx.lineTo(draft.end[0], draft.end[1]);
      ctx.stroke();
      ctx.restore();
    }
    if (fogRect) {
      ctx.save();
      ctx.fillStyle = tool === "reveal" ? "rgba(240,214,138,0.22)" : "rgba(90,60,140,0.25)";
      ctx.strokeStyle = "#f0d68a";
      ctx.lineWidth = 2 / scale;
      const x = Math.min(fogRect.start[0], fogRect.end[0]);
      const y = Math.min(fogRect.start[1], fogRect.end[1]);
      const w = Math.abs(fogRect.end[0] - fogRect.start[0]);
      const h = Math.abs(fogRect.end[1] - fogRect.start[1]);
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }, [activeMap, gridType, isGm, localTokens, mapTokens, playerPreview, selectedIds, showGmLayer, size.height, size.width, state, tool, view, draft, fogRect]);

  useEffect(() => {
    draw();
  }, [draw]);

  /* --------------------------- interactions --------------------------- */

  function eventPos(event: React.PointerEvent | React.MouseEvent | React.WheelEvent): { x: number; y: number } {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function tokenAt(worldX: number, worldY: number): TokenSummary | null {
    for (let index = mapTokens.length - 1; index >= 0; index -= 1) {
      const token = mapTokens[index];
      const position = localTokens[token.id] ?? [token.x, token.y];
      const radius = token.size / 2;
      if (Math.hypot(worldX - position[0], worldY - position[1]) <= radius) return token;
    }
    return null;
  }

  function canMoveToken(token: TokenSummary): boolean {
    if (isGm) return true;
    if (token.permissions.move === "gm") return false;
    if (token.permissions.move === "all") return state.me.permissions.moveOwnTokens;
    if (!state.me.permissions.moveOwnTokens) return false;
    return token.ownerId === state.me.userId || (token.characterId !== null && token.characterId === state.me.characterId);
  }

  function onWheel(event: React.WheelEvent) {
    event.preventDefault();
    const position = eventPos(event);
    const world = screenToWorld(position.x, position.y);
    const factor = Math.exp(-event.deltaY * 0.0015);
    const nextScale = Math.max(10, Math.min(260, view.scale * factor));
    setView({
      scale: nextScale,
      panX: position.x - world.x * nextScale,
      panY: position.y - world.y * nextScale,
    });
  }

  function onPointerDown(event: React.PointerEvent) {
    if (!activeMap) return;
    const position = eventPos(event);
    const world = screenToWorld(position.x, position.y);
    const canvas = canvasRef.current;
    canvas?.setPointerCapture(event.pointerId);

    // GM drawing tools
    if (tool !== "select" && tool !== "measure" && canEdit) {
      const snapped = snapPoint(world.x, world.y, tool === "wall" || tool === "door" || tool === "secretDoor" || tool === "window");
      if (tool === "reveal" || tool === "hide") {
        setFogRect({ start: [Math.floor(world.x), Math.floor(world.y)], end: [Math.floor(world.x) + 1, Math.floor(world.y) + 1] });
      } else if (tool === "erase") {
        void eraseShapeAt(snapped[0], snapped[1]);
      } else {
        setDraft({ start: snapped, end: snapped });
      }
      return;
    }

    if (tool === "measure") {
      setDraft({ start: [world.x, world.y], end: [world.x, world.y] });
      return;
    }

    const token = tokenAt(world.x, world.y);
    if (token) {
      const nextSelection = event.shiftKey ? Array.from(new Set([...selectedIds, token.id])) : selectedIds.includes(token.id) ? selectedIds : [token.id];
      onSelect(nextSelection);
      if (canMoveToken(token)) {
        const current = localTokens[token.id] ?? [token.x, token.y];
        dragRef.current = { tokenId: token.id, offset: [world.x - current[0], world.y - current[1]], moved: false };
      }
      return;
    }

    if (!event.shiftKey) onSelect([]);
    panRef.current = { startX: position.x, startY: position.y, panX: view.panX, panY: view.panY };
  }

  function onPointerMove(event: React.PointerEvent) {
    if (!activeMap) return;
    const position = eventPos(event);
    const world = screenToWorld(position.x, position.y);

    if (panRef.current) {
      const pan = panRef.current;
      setView((current) => ({ ...current, panX: pan.panX + (position.x - pan.startX), panY: pan.panY + (position.y - pan.startY) }));
      return;
    }

    if (draft) {
      const snapped = tool === "measure" ? ([world.x, world.y] as [number, number]) : snapPoint(world.x, world.y, true);
      setDraft({ start: draft.start, end: snapped });
      return;
    }

    if (fogRect) {
      setFogRect({ start: fogRect.start, end: [Math.floor(world.x) + 1, Math.floor(world.y) + 1] });
      return;
    }

    const drag = dragRef.current;
    if (drag) {
      const [sx, sy] = snapPoint(world.x - drag.offset[0], world.y - drag.offset[1], snapEnabled && !event.altKey);
      drag.moved = true;
      setLocalTokens((current) => ({ ...current, [drag.tokenId]: [sx, sy] }));
    }
  }

  function onPointerUp(event: React.PointerEvent) {
    if (!activeMap) return;
    const position = eventPos(event);
    const world = screenToWorld(position.x, position.y);

    if (panRef.current) {
      panRef.current = null;
      return;
    }

    if (fogRect) {
      const x = Math.min(fogRect.start[0], fogRect.end[0]);
      const y = Math.min(fogRect.start[1], fogRect.end[1]);
      const w = Math.abs(fogRect.end[0] - fogRect.start[0]);
      const h = Math.abs(fogRect.end[1] - fogRect.start[1]);
      setFogRect(null);
      void onCommand({ type: "map.fog", mapId: activeMap.id, action: tool === "reveal" ? "reveal" : "hide", rect: { x, y, w: Math.max(1, w), h: Math.max(1, h) } });
      return;
    }

    if (draft) {
      const finished = draft;
      setDraft(null);
      if (tool === "measure") return;
      void commitDraft(finished.start, finished.end);
      return;
    }

    const drag = dragRef.current;
    if (drag) {
      dragRef.current = null;
      const moved = localTokens[drag.tokenId];
      if (drag.moved && moved) {
        const group = selectedIds.includes(drag.tokenId) && selectedIds.length > 1 ? selectedIds : [drag.tokenId];
        const base = mapTokens.find((token) => token.id === drag.tokenId);
        if (base) {
          const dx = moved[0] - base.x;
          const dy = moved[1] - base.y;
          for (const tokenId of group) {
            const token = mapTokens.find((item) => item.id === tokenId);
            if (!token) continue;
            const targetX = token.x + dx;
            const targetY = token.y + dy;
            setLocalTokens((current) => ({ ...current, [tokenId]: [targetX, targetY] }));
            void onCommand({ type: "token.move", tokenId, x: targetX, y: targetY }).finally(() => {
              setLocalTokens((current) => {
                const next = { ...current };
                delete next[tokenId];
                return next;
              });
            });
          }
        }
      } else {
        setLocalTokens((current) => {
          const next = { ...current };
          delete next[drag.tokenId];
          return next;
        });
      }
    }
    void world;
  }

  async function commitDraft(start: [number, number], end: [number, number]) {
    if (!activeMap || !canEdit) return;
    const base: MapShape = { id: newId(), kind: "wall", layer: "walls", points: [start, end], blocksLight: true, blocksMove: true, color: "#e8dcc0" };
    let shape: MapShape;
    switch (tool) {
      case "wall":
        shape = base;
        break;
      case "door":
        shape = { ...base, kind: "door", open: false, secret: false, color: "#c98f3d", label: "Porta" };
        break;
      case "secretDoor":
        shape = { ...base, kind: "secretDoor", open: false, secret: true, color: "#8a6f3d", label: "Passagem secreta" };
        break;
      case "window":
        shape = { ...base, kind: "window", color: "#7fb3c8", label: "Janela" };
        break;
      case "light":
        shape = { id: newId(), kind: "light", layer: "lighting", x: end[0], y: end[1], radius: 6, intensity: 0.85, flicker: true, color: "#ffb347", label: "Luz" };
        break;
      case "object":
        shape = { id: newId(), kind: "object", layer: "objects", x: start[0], y: start[1], w: Math.max(1, Math.abs(end[0] - start[0])), h: Math.max(1, Math.abs(end[1] - start[1])), fill: "#6b4f2a", color: "#2b2118", blocksLight: true, blocksMove: true, label: "Objeto" };
        break;
      case "terrain":
        shape = { id: newId(), kind: "terrain", layer: "terrain", x: start[0], y: start[1], w: Math.max(1, Math.abs(end[0] - start[0])), h: Math.max(1, Math.abs(end[1] - start[1])), fill: "rgba(120,110,95,0.4)", label: "Terreno" };
        break;
      case "text":
        shape = { id: newId(), kind: "text", layer: "gm", x: end[0], y: end[1], label: "Anotação do mestre" };
        break;
      default:
        return;
    }
    await onCommand({ type: "map.update", mapId: activeMap.id, patch: { shapes: [...activeMap.shapes, shape] } });
  }

  async function eraseShapeAt(wx: number, wy: number) {
    if (!activeMap || !canEdit) return;
    let bestIndex = -1;
    let bestDistance = 1.4;
    activeMap.shapes.forEach((shape, index) => {
      const distance = shapeDistance(shape, wx, wy);
      if (distance !== null && distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    if (bestIndex === -1) return;
    const next = activeMap.shapes.filter((_, index) => index !== bestIndex);
    await onCommand({ type: "map.update", mapId: activeMap.id, patch: { shapes: next } });
  }

  if (!activeMap) {
    return (
      <div className="grid h-full place-items-center rounded-lg border border-dashed border-[color:var(--color-border)] p-8 text-sm text-[color:var(--color-ink-soft)]">
        Nenhum mapa nesta campanha. Crie um na preparação da campanha.
      </div>
    );
  }

  const fogDisabled = activeMap.fog.enabled === false;
  const measurement = draft && tool === "measure" ? Math.hypot(draft.end[0] - draft.start[0], draft.end[1] - draft.start[1]) : null;

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden rounded-lg border border-[color:var(--color-border)] bg-[#0e0b08]">
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height, touchAction: "none", cursor: tool === "select" ? "grab" : "crosshair" }}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(event) => event.preventDefault()}
        aria-label={`Mapa ${activeMap.name}`}
      />
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1 text-[11px]">
        <span className="pointer-events-auto rounded bg-black/60 px-2 py-1 text-[color:var(--color-parchment)]">
          {activeMap.name} · {activeMap.width}×{activeMap.height} · zoom {(view.scale / gridSize).toFixed(2)}×
        </span>
        {fogDisabled && isGm && <span className="rounded bg-black/60 px-2 py-1 text-[color:var(--color-gold-soft)]">Neblina desligada</span>}
        {measurement !== null && (
          <span className="rounded bg-black/60 px-2 py-1 text-[color:var(--color-gold-soft)]">Distância: {measurement.toFixed(1)} células</span>
        )}
      </div>
      <div className="absolute bottom-3 right-3 flex gap-1">
        <button className="btn px-2 py-1 text-xs" onClick={() => setView((current) => ({ ...current, scale: Math.min(260, current.scale * 1.2) }))} aria-label="Aumentar zoom">
          +
        </button>
        <button className="btn px-2 py-1 text-xs" onClick={() => setView((current) => ({ ...current, scale: Math.max(10, current.scale / 1.2) }))} aria-label="Diminuir zoom">
          −
        </button>
        <button className="btn px-2 py-1 text-xs" onClick={fitToMap}>
          Encaixar
        </button>
      </div>
      <p className="pointer-events-none absolute bottom-3 left-3 max-w-[70%] text-[11px] text-[color:var(--color-parchment)]/70">
        Arraste para mover · roda do mouse para zoom · Shift+clique seleciona vários tokens · Alt durante o arraste ignora o encaixe na grade
      </p>
    </div>
  );
}

/* ------------------------------ helpers ------------------------------ */

function getViewerTokens(state: TableState, tokens: TokenSummary[], isGm: boolean, playerPreview: boolean): TokenSummary[] {
  if (isGm && !playerPreview) return [];
  const shared = state.campaign.settings.table.visionMode === "shared";
  const pcs = tokens.filter((token) => token.kind === "pc");
  if (shared) return pcs;
  const own = pcs.filter(
    (token) => token.ownerId === state.me.userId || (token.characterId !== null && token.characterId === state.me.characterId),
  );
  return own.length > 0 ? own : [];
}

function drawShape(ctx: CanvasRenderingContext2D, shape: MapShape, scale: number) {
  switch (shape.kind) {
    case "wall":
    case "door":
    case "secretDoor":
    case "window": {
      if (!shape.points || shape.points.length < 2) return;
      ctx.strokeStyle = shape.color ?? "#e8dcc0";
      ctx.lineWidth = shape.kind === "window" ? 0.16 : 0.14;
      if (shape.kind === "secretDoor") ctx.setLineDash([0.2, 0.12]);
      if (shape.open && (shape.kind === "door" || shape.kind === "secretDoor")) ctx.setLineDash([0.08, 0.14]);
      ctx.beginPath();
      shape.points.forEach(([px, py], index) => (index === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();
      ctx.setLineDash([]);
      if (shape.label && shape.points.length === 2) {
        const [ax, ay] = shape.points[0];
        const [bx, by] = shape.points[1];
        ctx.fillStyle = shape.kind === "secretDoor" ? "#d9c48f" : "#f0e2bf";
        ctx.font = "500 0.28px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(shape.kind === "secretDoor" ? "✧" : shape.open ? "◌" : "▮", (ax + bx) / 2, (ay + by) / 2 + 0.1);
      }
      break;
    }
    case "object":
    case "terrain":
    case "area": {
      if (shape.x === undefined || shape.y === undefined || shape.w === undefined || shape.h === undefined) return;
      ctx.fillStyle = shape.fill ?? (shape.kind === "terrain" ? "rgba(120,110,95,0.35)" : "#6b4f2a");
      ctx.fillRect(shape.x, shape.y, shape.w, shape.h);
      ctx.strokeStyle = shape.color ?? "rgba(20,14,8,0.7)";
      ctx.lineWidth = 0.05;
      ctx.strokeRect(shape.x, shape.y, shape.w, shape.h);
      if (shape.label) {
        ctx.fillStyle = "rgba(245,234,214,0.85)";
        ctx.font = "500 0.24px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(shape.label, shape.x + shape.w / 2, shape.y + shape.h / 2 + 0.08);
      }
      break;
    }
    case "light": {
      if (shape.x === undefined || shape.y === undefined) return;
      ctx.beginPath();
      ctx.arc(shape.x, shape.y, 0.18, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,190,90,0.9)";
      ctx.fill();
      break;
    }
    case "text": {
      if (shape.x === undefined || shape.y === undefined) return;
      ctx.fillStyle = "#d9c48f";
      ctx.font = "italic 0.26px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(shape.label ?? "", shape.x, shape.y);
      break;
    }
    default:
      break;
  }
  void scale;
}

function shapeDistance(shape: MapShape, wx: number, wy: number): number | null {
  if (shape.points && shape.points.length >= 2) {
    let best: number | null = null;
    for (let index = 0; index < shape.points.length - 1; index += 1) {
      const [ax, ay] = shape.points[index];
      const [bx, by] = shape.points[index + 1];
      const distance = pointToSegment(wx, wy, ax, ay, bx, by);
      if (best === null || distance < best) best = distance;
    }
    return best;
  }
  if (shape.x !== undefined && shape.y !== undefined && shape.w !== undefined && shape.h !== undefined) {
    const cx = Math.min(shape.x + shape.w, Math.max(shape.x, wx));
    const cy = Math.min(shape.y + shape.h, Math.max(shape.y, wy));
    return Math.hypot(wx - cx, wy - cy);
  }
  if (shape.x !== undefined && shape.y !== undefined) return Math.hypot(wx - shape.x, wy - shape.y);
  return null;
}

function pointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function fogCellKeysForRect(x: number, y: number, w: number, h: number): string[] {
  const keys: string[] = [];
  for (let col = Math.floor(x); col < x + w; col += 1) {
    for (let row = Math.floor(y); row < y + h; row += 1) keys.push(cellKey(col, row));
  }
  return keys;
}
