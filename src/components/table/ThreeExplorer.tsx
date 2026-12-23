"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { MapSummary, TokenSummary } from "@/lib/tableTypes";
import { segmentsForShapes, type Segment } from "@/lib/vtt/vision";

interface ThreeExplorerProps {
  map: MapSummary;
  tokens: TokenSummary[];
  playerPosition: TokenSummary | null;
  onExit: () => void;
}

/**
 * Optional first-person exploration of the tactical map.
 * Geometry is derived from the same walls/doors/objects used by the 2D renderer
 * and token coordinates are shared, so both views stay consistent.
 */
export default function ThreeExplorer({ map, tokens, playerPosition, onExit }: ThreeExplorerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [locked, setLocked] = useState(false);
  const [quality, setQuality] = useState<"low" | "high">("low");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07060a);
    scene.fog = new THREE.FogExp2(0x07060a, 0.06);

    const camera = new THREE.PerspectiveCamera(70, container.clientWidth / Math.max(1, container.clientHeight), 0.05, 200);
    const renderer = new THREE.WebGLRenderer({ antialias: quality === "high", powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 2 : 1));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = quality === "high";
    container.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0x9fb4d0, 0x1a140c, 0.35));

    // Floor
    const floorGeometry = new THREE.PlaneGeometry(map.width, map.height);
    const floorMaterial = new THREE.MeshStandardMaterial({ color: 0x3a2f22, roughness: 0.95 });
    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(map.width / 2, 0, map.height / 2);
    floor.receiveShadow = quality === "high";
    scene.add(floor);

    if (map.settings.backgroundUrl) {
      new THREE.TextureLoader().load(map.settings.backgroundUrl, (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        floorMaterial.map = texture;
        floorMaterial.color.set(0xffffff);
        floorMaterial.needsUpdate = true;
      });
    }

    // Walls, doors, windows
    const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x9a8b70, roughness: 0.9 });
    const doorMaterial = new THREE.MeshStandardMaterial({ color: 0xb07a34, roughness: 0.8 });
    const windowMaterial = new THREE.MeshStandardMaterial({ color: 0x7fb3c8, transparent: true, opacity: 0.35 });
    const wallHeight = 2.4;

    for (const shape of map.shapes) {
      if (!shape.points || shape.points.length < 2) continue;
      if (shape.kind === "secretDoor") continue; // hidden passages have no 3D geometry
      if (shape.kind !== "wall" && shape.kind !== "door" && shape.kind !== "window") continue;
      if (shape.kind === "door" && shape.open) continue;
      for (let index = 0; index < shape.points.length - 1; index += 1) {
        const [ax, ay] = shape.points[index];
        const [bx, by] = shape.points[index + 1];
        const length = Math.hypot(bx - ax, by - ay);
        if (length < 0.05) continue;
        const geometry = new THREE.BoxGeometry(length, wallHeight, 0.2);
        const mesh = new THREE.Mesh(geometry, shape.kind === "window" ? windowMaterial : shape.kind === "door" ? doorMaterial : wallMaterial);
        mesh.position.set((ax + bx) / 2, wallHeight / 2, (ay + by) / 2);
        mesh.rotation.y = -Math.atan2(by - ay, bx - ax);
        mesh.castShadow = quality === "high";
        mesh.receiveShadow = quality === "high";
        scene.add(mesh);
      }
    }

    // Objects as blocks
    for (const shape of map.shapes) {
      if (shape.kind !== "object" || shape.x === undefined || shape.y === undefined || shape.w === undefined || shape.h === undefined) continue;
      const height = Math.min(1.6, 0.6 + Math.max(shape.w, shape.h) * 0.2);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(shape.w, height, shape.h),
        new THREE.MeshStandardMaterial({ color: 0x6b4f2a, roughness: 0.85 }),
      );
      mesh.position.set(shape.x + shape.w / 2, height / 2, shape.y + shape.h / 2);
      mesh.castShadow = quality === "high";
      scene.add(mesh);
    }

    // Light sources
    for (const shape of map.shapes) {
      if (shape.kind !== "light" || shape.x === undefined || shape.y === undefined) continue;
      const light = new THREE.PointLight(0xffb347, shape.intensity ?? 0.9, (shape.radius ?? 6) * 1.6, 1.6);
      light.position.set(shape.x, 1.9, shape.y);
      if (quality === "high") {
        light.castShadow = true;
        light.shadow.mapSize.set(512, 512);
      }
      scene.add(light);
    }

    // Tokens as columns
    for (const token of tokens) {
      const column = new THREE.Mesh(
        new THREE.CylinderGeometry(token.size * 0.35, token.size * 0.42, 1.2, 14),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(token.color || "#c9a227"), roughness: 0.6 }),
      );
      column.position.set(token.x, 0.6, token.y);
      scene.add(column);
    }

    // Player state
    const occluders: Segment[] = segmentsForShapes(map.shapes, { forLight: false });
    const position = new THREE.Vector3(playerPosition?.x ?? map.width / 2, 1.6, playerPosition?.y ?? map.height / 2);
    let yaw = 0;
    let pitch = 0;
    camera.position.copy(position);

    const keys = new Set<string>();
    const onKeyDown = (event: KeyboardEvent) => {
      keys.add(event.key.toLowerCase());
      if (event.key === "Escape") onExit();
    };
    const onKeyUp = (event: KeyboardEvent) => keys.delete(event.key.toLowerCase());
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const onMouseMove = (event: MouseEvent) => {
      if (document.pointerLockElement !== renderer.domElement) return;
      yaw -= event.movementX * 0.0025;
      pitch = Math.max(-1.2, Math.min(1.2, pitch - event.movementY * 0.002));
    };
    document.addEventListener("mousemove", onMouseMove);

    const onPointerLockChange = () => setLocked(document.pointerLockElement === renderer.domElement);
    document.addEventListener("pointerlockchange", onPointerLockChange);

    const canvas = renderer.domElement;
    const requestLock = () => {
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    };
    canvas.addEventListener("click", requestLock);
    canvas.addEventListener("pointerdown", requestLock);

    const blocked = (x: number, z: number): boolean => {
      if (x < 0.4 || z < 0.4 || x > map.width - 0.4 || z > map.height - 0.4) return true;
      for (const segment of occluders) {
        const dx = segment.bx - segment.ax;
        const dz = segment.by - segment.ay;
        const lengthSquared = dx * dx + dz * dz;
        if (lengthSquared === 0) continue;
        const t = Math.max(0, Math.min(1, ((x - segment.ax) * dx + (z - segment.ay) * dz) / lengthSquared));
        const px = segment.ax + t * dx;
        const pz = segment.ay + t * dz;
        if (Math.hypot(x - px, z - pz) < 0.32) return true;
      }
      return false;
    };

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const delta = Math.min(0.05, (now - last) / 1000);
      last = now;
      const forwardSpeed = keys.has("shift") ? 4.2 : 2.4;
      const forward = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0);
      const strafe = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
      if (forward !== 0 || strafe !== 0) {
        const directionX = Math.sin(yaw) * -forward + Math.cos(yaw) * strafe;
        const directionZ = Math.cos(yaw) * -forward - Math.sin(yaw) * strafe;
        const length = Math.hypot(directionX, directionZ) || 1;
        const stepX = (directionX / length) * forwardSpeed * delta;
        const stepZ = (directionZ / length) * forwardSpeed * delta;
        if (!blocked(position.x + stepX, position.z)) position.x += stepX;
        if (!blocked(position.x, position.z + stepZ)) position.z += stepZ;
      }
      if (keys.has("q")) yaw += delta * 1.8;
      if (keys.has("e")) yaw -= delta * 1.8;
      camera.position.copy(position);
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      canvas.removeEventListener("click", requestLock);
      canvas.removeEventListener("pointerdown", requestLock);
      if (document.pointerLockElement === canvas) document.exitPointerLock?.();
      renderer.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const material = object.material;
          if (Array.isArray(material)) material.forEach((item) => item.dispose());
          else material.dispose();
        }
      });
      if (renderer.domElement.parentElement === container) container.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.id, map.version, quality, playerPosition?.id]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg border border-[color:var(--color-border)] bg-black">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-3 top-3 space-y-1 text-[11px] text-[color:var(--color-parchment)]">
        <p className="rounded bg-black/60 px-2 py-1">
          <strong>Exploração 3D</strong> — clique para capturar o mouse · W/A/S/D mover · Shift correr · Q/E girar · Esc sair
        </p>
        {!locked && <p className="rounded bg-black/60 px-2 py-1">Clique na cena para olhar ao redor (mouse capturado).</p>}
        {!playerPosition && <p className="rounded bg-black/60 px-2 py-1 text-[color:var(--color-gold-soft)]">Sem token seu neste mapa: a câmera inicia no centro.</p>}
      </div>
      <div className="absolute right-3 top-3 flex gap-1">
        <button className={`btn px-2 py-1 text-xs ${quality === "low" ? "chip-active" : ""}`} onClick={() => setQuality("low")}>
          Baixa
        </button>
        <button className={`btn px-2 py-1 text-xs ${quality === "high" ? "chip-active" : ""}`} onClick={() => setQuality("high")}>
          Alta
        </button>
        <button className="btn px-2 py-1 text-xs" onClick={onExit}>
          Sair do 3D
        </button>
      </div>
    </div>
  );
}
