/** Grid math for square and hex grids. Pure functions, used by renderer + server. */
import type { GridType } from "../types";

export const SQRT3 = Math.sqrt(3);

export interface Cell {
  col: number;
  row: number;
}

export function cellKey(col: number, row: number): string {
  return `${col}:${row}`;
}

export function parseCellKey(key: string): Cell {
  const [col, row] = key.split(":").map(Number);
  return { col: col ?? 0, row: row ?? 0 };
}

/** Pointy-top hexes; hex width equals `gridSize`, so rows are slightly shorter. */
export function hexRadius(gridSize: number): number {
  return gridSize / SQRT3;
}

/** Center of a cell in pixels. */
export function cellCenter(cell: Cell, gridType: GridType, gridSize: number): { x: number; y: number } {
  if (gridType === "hex") {
    const r = hexRadius(gridSize);
    const x = gridSize * (cell.col + 0.5 * (cell.row & 1));
    const y = 1.5 * r * cell.row;
    return { x, y };
  }
  if (gridType === "none") return { x: (cell.col + 0.5) * gridSize, y: (cell.row + 0.5) * gridSize };
  return { x: (cell.col + 0.5) * gridSize, y: (cell.row + 0.5) * gridSize };
}

export function hexCornerPoints(center: { x: number; y: number }, gridSize: number): [number, number][] {
  const r = hexRadius(gridSize);
  const points: [number, number][] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    points.push([center.x + r * Math.cos(angle), center.y + r * Math.sin(angle)]);
  }
  return points;
}

export function pixelToCell(x: number, y: number, gridType: GridType, gridSize: number): Cell {
  if (gridType === "hex") {
    const r = hexRadius(gridSize);
    // Approximate inverse: find nearest hex by testing the neighborhood.
    const approxRow = Math.round(y / (1.5 * r));
    let best: Cell = { col: 0, row: 0 };
    let bestDist = Infinity;
    for (let row = approxRow - 1; row <= approxRow + 1; row += 1) {
      const approxCol = Math.round(x / gridSize - 0.5 * (row & 1));
      for (let col = approxCol - 1; col <= approxCol + 1; col += 1) {
        const c = cellCenter({ col, row }, "hex", gridSize);
        const d = (c.x - x) ** 2 + (c.y - y) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = { col, row };
        }
      }
    }
    return best;
  }
  return { col: Math.floor(x / gridSize), row: Math.floor(y / gridSize) };
}

export function cellBounds(gridType: GridType, gridSize: number, cols: number, rows: number) {
  if (gridType === "hex") {
    const r = hexRadius(gridSize);
    return { width: cols * gridSize + gridSize * 0.5, height: 1.5 * r * rows + r * 0.5 };
  }
  return { width: cols * gridSize, height: rows * gridSize };
}

/** Distance in grid units. */
export function cellDistance(a: Cell, b: Cell, gridType: GridType, diagonal: 1 | 1.5 = 1): number {
  if (gridType === "hex") {
    const ax = a.col - ((a.row - (a.row & 1)) / 2);
    const az = a.row;
    const bx = b.col - ((b.row - (b.row & 1)) / 2);
    const bz = b.row;
    const dx = ax - bx;
    const dz = az - bz;
    const dy = dx + dz;
    return Math.max(Math.abs(dx), Math.abs(dz), Math.abs(dy));
  }
  const dx = Math.abs(a.col - b.col);
  const dy = Math.abs(a.row - b.row);
  const diag = Math.min(dx, dy);
  const straight = Math.max(dx, dy) - diag;
  return straight + diag * (diagonal === 1.5 ? 1.5 : 1);
}

export function hexNeighbors(cell: Cell): Cell[] {
  const odd = cell.row & 1;
  const evenDirs = [
    [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [0, 1],
  ];
  const oddDirs = [
    [-1, 0], [-1, 1], [0, -1], [1, 1], [1, 0], [0, 1],
  ];
  const dirs = odd ? oddDirs : evenDirs;
  return dirs.map(([dc, dr]) => ({ col: cell.col + dc, row: cell.row + dr }));
}
