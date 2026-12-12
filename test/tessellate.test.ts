import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { tessellate } from '../src/game/tessellate';

/** Every edge of every triangle, by rounded endpoint positions. */
function edges(g: THREE.BufferGeometry): Map<string, number> {
  const p = g.getAttribute('position');
  const k = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e4)).join(',');
  const out = new Map<string, number>();
  for (let t = 0; t < p.count; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = k(t + e);
      const b = k(t + ((e + 1) % 3));
      const key = a < b ? a + '|' + b : b + '|' + a;
      out.set(key, (out.get(key) ?? 0) + 1);
    }
  return out;
}

function longest(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  let m = 0;
  for (let t = 0; t < p.count; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = t + e;
      const b = t + ((e + 1) % 3);
      m = Math.max(m, Math.hypot(p.getX(a) - p.getX(b), p.getY(a) - p.getY(b), p.getZ(a) - p.getZ(b)));
    }
  return m;
}

function area(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  const v = (i: number) => new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
  let s = 0;
  for (let t = 0; t < p.count; t += 3)
    s +=
      v(t + 1)
        .sub(v(t))
        .cross(v(t + 2).sub(v(t)))
        .length() / 2;
  return s;
}

describe('tessellate', () => {
  it('leaves small geometry alone', () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    expect(tessellate(g, 1.5)).toBe(false);
    expect(g.getIndex()).not.toBeNull();
  });

  it('splits a long thin box until every edge is short, keeping its surface and closing every seam', () => {
    const g = new THREE.BoxGeometry(20, 3, 0.2);
    const before = area(g.toNonIndexed());
    expect(tessellate(g, 1.5)).toBe(true);
    expect(longest(g)).toBeLessThanOrEqual(1.5 + 1e-6);
    expect(area(g)).toBeCloseTo(before, 4);
    // A closed surface without T-junctions: each edge is shared by exactly two triangles.
    for (const n of edges(g).values()) expect(n).toBe(2);
  });

  it('keeps material groups and interpolates the other attributes', () => {
    const g = new THREE.PlaneGeometry(6, 6);
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255]), 3, true));
    g.addGroup(0, 3, 0);
    g.addGroup(3, 3, 1);
    expect(tessellate(g, 1.5)).toBe(true);
    expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1]);
    expect(g.groups[0].count + g.groups[1].count).toBe(g.getAttribute('position').count);
    const c = g.getAttribute('color');
    for (let i = 0; i < c.count; i++) expect(c.getX(i) + c.getZ(i)).toBeCloseTo(1, 5);
    const n = g.getAttribute('normal');
    for (let i = 0; i < n.count; i++) expect(n.getZ(i)).toBeCloseTo(1, 5);
  });
});
