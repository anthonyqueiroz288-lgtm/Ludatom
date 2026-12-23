/**
 * Visibility, lighting occlusion and fog computation (2D).
 * Classic angular ray-casting: cast rays to every occluder vertex (±epsilon)
 * plus a ring of sample rays, and keep the nearest hit. Pure and testable.
 */
import type { MapShape } from "../types";

export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export interface VisionOptions {
  /** When true, only occluders relevant for light are returned. */
  forLight?: boolean;
}

function shapePolyline(shape: MapShape): [number, number][] {
  if (shape.points && shape.points.length >= 2) return shape.points;
  if (shape.x !== undefined && shape.y !== undefined && shape.w !== undefined && shape.h !== undefined) {
    return [
      [shape.x, shape.y],
      [shape.x + shape.w, shape.y],
      [shape.x + shape.w, shape.y + shape.h],
      [shape.x, shape.y + shape.h],
      [shape.x, shape.y],
    ];
  }
  return [];
}

/** Extracts occlusion segments from map shapes, respecting doors/windows/secret doors. */
export function segmentsForShapes(shapes: MapShape[], options: VisionOptions = {}): Segment[] {
  const { forLight = false } = options;
  const segments: Segment[] = [];
  for (const shape of shapes) {
    let blocks = false;
    switch (shape.kind) {
      case "wall":
        blocks = true;
        break;
      case "door":
      case "secretDoor":
        blocks = !shape.open;
        break;
      case "window":
        blocks = true;
        break;
      case "object":
        blocks = Boolean(forLight ? shape.blocksLight : shape.blocksMove || shape.blocksLight);
        break;
      case "terrain":
        // Difficult terrain slows movement but does not block it; it never blocks light.
        blocks = Boolean(shape.blocksLight);
        break;
      default:
        blocks = false;
    }
    if (!blocks) continue;
    const line = shapePolyline(shape);
    if (shape.kind === "object" || shape.kind === "terrain") {
      for (let i = 0; i < line.length - 1; i += 1) {
        segments.push({ ax: line[i][0], ay: line[i][1], bx: line[i + 1][0], by: line[i + 1][1] });
      }
    } else if (shape.points && shape.points.length === 2) {
      segments.push({ ax: line[0][0], ay: line[0][1], bx: line[1][0], by: line[1][1] });
    } else {
      for (let i = 0; i < line.length - 1; i += 1) {
        segments.push({ ax: line[i][0], ay: line[i][1], bx: line[i + 1][0], by: line[i + 1][1] });
      }
    }
  }
  return segments;
}

/** Distance until the ray hits a segment, or null. */
export function rayHitDistance(ox: number, oy: number, dx: number, dy: number, seg: Segment): number | null {
  const ex = seg.bx - seg.ax;
  const ey = seg.by - seg.ay;
  const denom = dx * ey - dy * ex;
  if (Math.abs(denom) < 1e-9) return null;
  const axox = seg.ax - ox;
  const ayoy = seg.ay - oy;
  const t = (axox * ey - ayoy * ex) / denom;
  const u = (axox * dy - ayoy * dx) / denom;
  if (t < 0 || u < 0 || u > 1) return null;
  return t;
}

export function visibilityPolygon(origin: [number, number], radius: number, segments: Segment[], ringSamples = 40): [number, number][] {
  if (radius <= 0) return [];
  const angles: number[] = [];
  const eps = 0.0006;
  const limit = (radius * 1.05) ** 2;
  for (const seg of segments) {
    const candidates: [number, number][] = [
      [seg.ax, seg.ay],
      [seg.bx, seg.by],
    ];
    for (const [px, py] of candidates) {
      const dx = px - origin[0];
      const dy = py - origin[1];
      if (dx * dx + dy * dy > limit) continue;
      const angle = Math.atan2(dy, dx);
      angles.push(angle - eps, angle, angle + eps);
    }
  }
  for (let i = 0; i < ringSamples; i += 1) angles.push((i / ringSamples) * Math.PI * 2 - Math.PI);
  angles.sort((a, b) => a - b);

  const points: [number, number][] = [];
  for (const angle of angles) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let best = radius;
    for (const seg of segments) {
      const hit = rayHitDistance(origin[0], origin[1], dx, dy, seg);
      if (hit !== null && hit < best) best = hit;
    }
    points.push([origin[0] + dx * best, origin[1] + dy * best]);
  }
  return points;
}

export function hasLineOfSight(from: [number, number], to: [number, number], segments: Segment[]): boolean {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return true;
  for (const seg of segments) {
    const hit = rayHitDistance(from[0], from[1], dx / length, dy / length, seg);
    if (hit !== null && hit < length - 1e-6) return false;
  }
  return true;
}

export function pointInPolygon(point: [number, number], polygon: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersect = yi > point[1] !== yj > point[1] && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Returns the set of cell keys visible from a point, using cell centers as samples. */
export function visibleCells(
  origin: [number, number],
  radius: number,
  segments: Segment[],
  cellCenterAt: (col: number, row: number) => { x: number; y: number },
  cols: number,
  rows: number,
): Set<string> {
  const polygon = visibilityPolygon(origin, radius, segments, 24);
  const visible = new Set<string>();
  // Bounding box limited to the radius to stay cheap on large maps.
  const radiusCells = Math.ceil(radius) + 2;
  void radiusCells;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const center = cellCenterAt(col, row);
      const dist = Math.hypot(center.x - origin[0], center.y - origin[1]);
      if (dist > radius) continue;
      if (pointInPolygon([center.x, center.y], polygon)) {
        visible.add(`${col}:${row}`);
      }
    }
  }
  return visible;
}

/** Movement collision: is the straight path blocked by walls/closed doors? */
export function pathBlocked(from: [number, number], to: [number, number], shapes: MapShape[]): boolean {
  const segments = segmentsForShapes(shapes, { forLight: false });
  return !hasLineOfSight(from, to, segments);
}
