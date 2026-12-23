/**
 * Core engine tests. Run with:
 *   node --test --experimental-strip-types tests/
 * These cover pure logic only: dice, visibility, grid and permissions.
 * Integration checks that need PostgreSQL are documented in docs/TESTING.md.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { FormulaError, parseFormula, rollFormula } from "../src/lib/dice.ts";
import { canMoveToken, canSeeToken, defaultPermissions, mergePermissions } from "../src/lib/permissions.ts";
import { cellCenter, cellDistance, cellKey, parseCellKey, pixelToCell } from "../src/lib/vtt/grid.ts";
import { hasLineOfSight, segmentsForShapes, visibilityPolygon, visibleCells } from "../src/lib/vtt/vision.ts";
import type { MapShape } from "../src/lib/types.ts";

/* ------------------------------- dice ------------------------------- */

test("dice: parses multiple terms, modifiers and keep rules", () => {
  const parsed = parseFormula("2d6+1d8-1+4d6kh3");
  assert.equal(parsed.dice.length, 3);
  assert.equal(parsed.dice[0].count, 2);
  assert.equal(parsed.dice[2].keep?.mode, "h");
  assert.equal(parsed.dice[2].keep?.n, 3);
  assert.equal(parsed.constant, -1);
});

test("dice: rejects malformed formulas", () => {
  assert.throws(() => parseFormula(""), FormulaError);
  assert.throws(() => parseFormula("d"), FormulaError);
  assert.throws(() => parseFormula("2d"), FormulaError);
  assert.throws(() => parseFormula("2x6"), FormulaError);
  assert.throws(() => parseFormula("101d6"), FormulaError);
  assert.throws(() => parseFormula("1d2000"), FormulaError);
});

test("dice: server-side RNG produces the logged result", () => {
  const result = rollFormula("3d6+2", () => 4);
  assert.equal(result.total, 14);
  assert.deepEqual(result.terms[0].rolls, [4, 4, 4]);
  assert.equal(result.modifier, 2);
});

test("dice: keep-highest drops the lowest dice", () => {
  const sequence = [2, 6, 4, 1];
  let index = 0;
  const result = rollFormula("4d6kh3", () => sequence[index++] ?? 1);
  assert.deepEqual(result.terms[0].rolls, [2, 6, 4, 1]);
  assert.deepEqual([...result.terms[0].kept].sort((a, b) => a - b), [2, 4, 6]);
  assert.deepEqual(result.terms[0].dropped, [1]);
  assert.equal(result.total, 12);
});

test("dice: advantage uses the highest of two d20", () => {
  const sequence = [3, 17];
  let index = 0;
  const result = rollFormula("2d20kh1+5", () => sequence[index++] ?? 1);
  assert.equal(result.total, 22);
  assert.deepEqual(result.terms[0].dropped, [3]);
});

/* ------------------------------ vision ------------------------------ */

const wall: MapShape = { id: "w1", kind: "wall", layer: "walls", points: [[0, 2], [10, 2]] };
const openDoor: MapShape = { id: "d1", kind: "door", layer: "walls", points: [[5, 2], [6, 2]], open: true };
const closedDoor: MapShape = { id: "d2", kind: "door", layer: "walls", points: [[5, 2], [6, 2]], open: false };
const windowShape: MapShape = { id: "win", kind: "window", layer: "walls", points: [[5, 2], [6, 2]] };

test("vision: a wall blocks line of sight", () => {
  const segments = segmentsForShapes([wall]);
  assert.equal(hasLineOfSight([5, 0], [5, 5], segments), false);
  assert.equal(hasLineOfSight([5, 0], [5, 1.5], segments), true);
});

test("vision: open doors do not block, closed doors and windows do", () => {
  assert.equal(hasLineOfSight([5.5, 1], [5.5, 3], segmentsForShapes([openDoor])), true);
  assert.equal(hasLineOfSight([5.5, 1], [5.5, 3], segmentsForShapes([closedDoor])), false);
  assert.equal(hasLineOfSight([5.5, 1], [5.5, 3], segmentsForShapes([windowShape])), false);
});

test("vision: visibility polygon never exceeds the radius", () => {
  const polygon = visibilityPolygon([5, 1], 6, segmentsForShapes([wall]));
  assert.ok(polygon.length > 3);
  for (const [x, y] of polygon) {
    const distance = Math.hypot(x - 5, y - 1);
    assert.ok(distance <= 6 + 1e-6, `point ${x},${y} is ${distance} away`);
  }
});

test("vision: cells behind a wall are not visible", () => {
  const segments = segmentsForShapes([wall]);
  const visible = visibleCells([5, 1], 6, segments, (col, row) => cellCenter({ col, row }, "square", 1), 12, 8);
  assert.ok(visible.has(cellKey(5, 1)));
  assert.equal(visible.has(cellKey(5, 5)), false);
});

/* ------------------------------- grid ------------------------------- */

test("grid: square distance uses diagonal cost option", () => {
  assert.equal(cellDistance({ col: 0, row: 0 }, { col: 3, row: 4 }, "square", 1), 4);
  assert.equal(cellDistance({ col: 0, row: 0 }, { col: 2, row: 2 }, "square", 1.5), 3);
});

test("grid: hex distance counts steps", () => {
  assert.equal(cellDistance({ col: 0, row: 0 }, { col: 3, row: 0 }, "hex", 1), 3);
  // Odd-r offset hexes: three steps are required to reach (2,2) from (0,0).
  assert.equal(cellDistance({ col: 0, row: 0 }, { col: 2, row: 2 }, "hex", 1), 3);
});

test("grid: pixel/cell conversions round trip", () => {
  const center = cellCenter({ col: 3, row: 2 }, "square", 70);
  const cell = pixelToCell(center.x, center.y, "square", 70);
  assert.deepEqual(cell, { col: 3, row: 2 });
  assert.deepEqual(parseCellKey(cellKey(7, 9)), { col: 7, row: 9 });
});

/* --------------------------- permissions ---------------------------- */

test("permissions: gm role gets every capability, spectator gets none obvious", () => {
  assert.equal(defaultPermissions("gm").revealFog, true);
  assert.equal(defaultPermissions("spectator").revealFog, false);
  assert.equal(defaultPermissions("player").drawMaps, false);
  assert.equal(mergePermissions(defaultPermissions("player"), { drawMaps: true }).drawMaps, true);
});

test("permissions: token movement respects GM role, ownership and token policy", () => {
  const gm = { userId: "gm", role: "gm" as const, permissions: defaultPermissions("gm") };
  const owner = { userId: "u1", role: "player" as const, permissions: defaultPermissions("player") };
  const stranger = { userId: "u2", role: "player" as const, permissions: defaultPermissions("player") };
  const token = { ownerId: "u1", characterId: null, permissions: { move: "owner" as const, view: "all" as const } };

  assert.equal(canMoveToken(gm, token), true);
  assert.equal(canMoveToken(owner, token), true);
  assert.equal(canMoveToken(stranger, token), false);

  const gmOnly = { ...token, permissions: { move: "gm" as const, view: "all" as const } };
  assert.equal(canMoveToken(owner, gmOnly), false);
  assert.equal(canMoveToken(gm, gmOnly), true);

  const everyone = { ...token, permissions: { move: "all" as const, view: "all" as const } };
  assert.equal(canMoveToken(stranger, everyone), true);
});

test("permissions: hidden tokens and gm-only visibility are never exposed to players", () => {
  const player = { userId: "u1", role: "player" as const, permissions: defaultPermissions("player") };
  const gm = { userId: "gm", role: "gm" as const, permissions: defaultPermissions("gm") };
  const token = { ownerId: "u1", characterId: null, permissions: { move: "owner" as const, view: "all" as const } };

  assert.equal(canSeeToken(player, { ...token, hiddenFromPlayers: true }), false);
  assert.equal(canSeeToken(gm, { ...token, hiddenFromPlayers: true }), true);
  assert.equal(canSeeToken(player, { ...token, permissions: { move: "owner", view: "gm" } }), false);
  assert.equal(canSeeToken(player, { ...token, ownerId: "someone-else", permissions: { move: "owner", view: "owner" } }), false);
});
