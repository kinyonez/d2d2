// Debug sheet: the exit door of many stages, seen at an angle so a door sunk into its wall shows.
// ?theme=palace&n=24&door=<id>&seed=1  — each cell: current placement (left) and the old fixed 0.14 m (right).
import * as THREE from 'three';
import { loadDoorAssets } from '../src/game/doorCatalog';
import { allDoors, buildDoor, doorFromIndex } from '../src/game/doors';
import { placeDoor } from '../src/game/doorPlacement';
import { buildLevel } from '../src/game/level';
import { generateStage } from '../src/gen/stage';
import type { ThemeId } from '../src/gen/types';

await loadDoorAssets('/doors/');
const q = new URLSearchParams(location.search);
const themes = (q.get('theme') ?? 'palace,canal,museum,islamic,hotel,desert').split(',') as ThemeId[];
const n = Number(q.get('n') ?? 8);
const from = Number(q.get('from') ?? 0);
const runSeed = Number(q.get('seed') ?? 1);
const forced = q.get('door') ? allDoors().find((d) => d.id === q.get('door')) : undefined;
const cell = 220;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(n * cell * 2, themes.length * cell);
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const report: string[] = [];
themes.forEach((theme, row) => {
  for (let i = from; i < from + n; i++) {
    const { plan, layout } = generateStage(runSeed, i, theme);
    const level = buildLevel(layout);
    const { pos, angle } = layout.markers.exit;
    const meta = forced ?? doorFromIndex(plan.exitDoor);
    const f = { x: Math.sin(angle), z: -Math.cos(angle) };
    const r = { x: f.z, z: -f.x };
    for (const old of [false, true]) {
      const door = buildDoor(meta);
      placeDoor(door, layout, level, pos, angle);
      if (old) {
        door.root.position.set(pos.x + f.x * 0.14, door.root.position.y, pos.z + f.z * 0.14);
        report[report.length - 1] += ` (old scale ${oldScale(layout, pos, f, meta.outerWidth ?? meta.width + 0.36, level.maxDoorHeight, meta.asset?.entry.outer.height ?? meta.height + 0.15).toFixed(2)})`;
        door.root.scale.x = oldScale(layout, pos, f, meta.outerWidth ?? meta.width + 0.36, level.maxDoorHeight, meta.asset?.entry.outer.height ?? meta.height + 0.15);
      } else {
        const off = (door.root.position.x - pos.x) * f.x + (door.root.position.z - pos.z) * f.z;
        report.push(`${theme} ${i} ${meta.id} offset ${off.toFixed(2)} scale ${door.root.scale.x.toFixed(2)}`);
      }
      const scene = new THREE.Scene();
      scene.background = level.background;
      scene.add(level.group, door.root, new THREE.HemisphereLight(0xffffff, 0x606060, 0.6));
      const cam = new THREE.PerspectiveCamera(60, 1, 0.05, 80);
      const y = door.root.position.y;
      cam.position.set(pos.x + f.x * 2.0 + r.x * 1.4, y + 1.5, pos.z + f.z * 2.0 + r.z * 1.4);
      cam.lookAt(pos.x, y + 1.1, pos.z);
      const x = ((i - from) * 2 + (old ? 1 : 0)) * cell;
      const yy = (themes.length - 1 - row) * cell;
      renderer.setViewport(x, yy, cell, cell);
      renderer.setScissor(x, yy, cell, cell);
      renderer.render(scene, cam);
      scene.remove(level.group);
    }
    level.dispose();
  }
});
const pre = document.createElement('pre');
pre.id = 'report';
pre.textContent = report.join('\n');
document.body.appendChild(pre);
(window as unknown as { done: boolean }).done = true;

/** The width squeeze before geometry probing: walkable cells only. */
function oldScale(layout: import('../src/gen/types').StageLayout, pos: { x: number; z: number }, f: { x: number; z: number }, outer: number, maxH: number | undefined, tall: number) {
  const w = layout.walkable;
  const p = { x: pos.x + f.x * 0.3, z: pos.z + f.z * 0.3 };
  const d = { x: f.z, z: -f.x };
  const step = w.cell / 4;
  const reach = (sign: number) => {
    let t = 0;
    while (t < 10 && w.get(w.cx(p.x + d.x * sign * (t + step)), w.cz(p.z + d.z * sign * (t + step)))) t += step;
    return t;
  };
  let s = Math.min(1, (reach(1) + reach(-1) - 0.1) / outer);
  if (maxH) s = Math.min(s, maxH / tall);
  return s;
}
