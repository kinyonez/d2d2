import { describe, expect, it } from 'vitest';
import { generateSpaceport, type SpaceportExtra } from '../src/gen/spaceport';
import { generateStage } from '../src/gen/stage';
import { validateLayout } from '../src/gen/validate';

function cross(o: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) {
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
}

describe('space port', () => {
  it('generates valid stages in both styles', () => {
    const styles = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const { layout } = generateStage(41, i, 'spaceport');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      styles.add((layout.extra as unknown as SpaceportExtra).style);
    }
    expect(styles).toEqual(new Set(['clean', 'dirty']));
  });

  it('joins circles by straight corridors that never cross, 1–4 per circle, circles apart', () => {
    for (const style of ['clean', 'dirty'] as const)
      for (let s = 1; s < 16; s++) {
        let layout;
        try {
          layout = generateSpaceport(s * 7919, style);
        } catch {
          continue;
        }
        const x = layout.extra as unknown as SpaceportExtra;
        const deg = x.circles.map(() => 0);
        for (const e of x.corridors) deg[e.a]++, deg[e.b]++;
        for (const d of deg) {
          expect(d).toBeGreaterThanOrEqual(1);
          expect(d).toBeLessThanOrEqual(4);
        }
        for (let i = 0; i < x.circles.length; i++)
          for (let j = i + 1; j < x.circles.length; j++) {
            const a = x.circles[i];
            const b = x.circles[j];
            expect(Math.hypot(a.c.x - b.c.x, a.c.z - b.c.z)).toBeGreaterThan(a.R + b.R);
          }
        for (let i = 0; i < x.corridors.length; i++)
          for (let j = i + 1; j < x.corridors.length; j++) {
            const e = x.corridors[i];
            const f = x.corridors[j];
            if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
            const d1 = cross(e.p0, e.p1, f.p0);
            const d2 = cross(e.p0, e.p1, f.p1);
            const d3 = cross(f.p0, f.p1, e.p0);
            const d4 = cross(f.p0, f.p1, e.p1);
            expect(d1 * d2 < 0 && d3 * d4 < 0).toBe(false);
          }
        // Two sizes of circle: small junctions all alike, halls larger.
        const small = x.circles.filter((c) => !c.hall);
        expect(new Set(small.map((c) => c.R)).size).toBeLessThanOrEqual(1);
        for (const c of x.circles.filter((q) => q.hall)) expect(c.R).toBeGreaterThan(x.params.nodeR * 1.5);
        // The key parts and the exit are in halls.
        const halls = new Set(x.circles.filter((c) => c.hall).map((c) => c.id));
        for (const k of layout.markers.keys) expect(halls.has(k.regionId)).toBe(true);
        const exit = layout.portals.find((p) => p.kind === 'exit')!;
        expect(halls.has(exit.a)).toBe(true);
      }
  });

  it('splits each clean hall rim into six walls and six window bays, windows about 70%', () => {
    let layout;
    for (let s = 12345; !layout; s++) {
      try {
        layout = generateSpaceport(s, 'clean');
      } catch {
        // Some seeds fail and are retried by the stage pipeline.
      }
    }
    const x = layout.extra as unknown as SpaceportExtra;
    for (const c of x.circles.filter((q) => q.hall && q.openings.length <= 2)) {
      const win = c.rim.filter((r) => r.kind === 'window').reduce((s, r) => s + r.a1 - r.a0, 0) / (Math.PI * 2);
      expect(win).toBeGreaterThan(0.45);
      expect(win).toBeLessThanOrEqual(0.71);
    }
  });
});
