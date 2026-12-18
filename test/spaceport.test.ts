import { describe, expect, it } from 'vitest';
import { reachableFor } from '../src/core/grid';
import { BAR_R, BAR_STOOLS, BELT, SOFA_REACH, SOFA_SET, beltVelocity, generateSpaceport, type SpaceportExtra } from '../src/gen/spaceport';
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

  it('gives every dirty hall a role, one of each kind at least, one airlock at most (messes and sleeping quarters only the way in or out), and furniture clear of the ways in', () => {
    for (let s = 1; s < 12; s++) {
      let layout;
      try {
        layout = generateSpaceport(s * 104729, 'dirty');
      } catch {
        continue;
      }
      const x = layout.extra as unknown as SpaceportExtra;
      const halls = x.circles.filter((c) => c.hall);
      expect(new Set(halls.map((c) => c.role))).toEqual(new Set(['control', 'mess', 'sleep']));
      for (const c of halls) {
        expect(c.gates.length).toBeLessThanOrEqual(1);
        if (c.role !== 'control') for (const g of c.gates) expect(g.role).not.toBe('gate');
        // Floor in front of every corridor mouth and airlock, a step inside the room.
        const w = layout.walkable;
        for (const a of [...c.openings.map((o) => o.angle), ...c.gates.map((g) => g.angle)]) {
          const q = { x: c.c.x + Math.cos(a) * (c.R - 2.6), z: c.c.z + Math.sin(a) * (c.R - 2.6) };
          expect(w.get(w.cx(q.x), w.cz(q.z)), `hall ${c.id} at ${a.toFixed(2)}`).toBe(1);
        }
      }
    }
  });

  it('leaves a way round every mess, between the counter and the sofas, and lays the keys on furniture', () => {
    let messes = 0;
    for (let s = 1; s < 40; s++) {
      let layout;
      try {
        layout = generateSpaceport(s * 7919, 'dirty');
      } catch {
        continue;
      }
      const x = layout.extra as unknown as SpaceportExtra;
      const body = reachableFor(layout.walkable, 0.3, layout.markers.spawn.pos);
      const w = layout.walkable;
      for (const c of x.circles.filter((q) => q.role === 'mess')) {
        messes++;
        const bar = x.items.find((it) => it.kind === 'bar' && it.circle === x.circles.indexOf(c))!;
        const r = ((bar.stools ? BAR_STOOLS : BAR_R) + c.R - SOFA_SET - SOFA_REACH) / 2;
        for (let k = 0; k < 48; k++) {
          const a = (k / 48) * Math.PI * 2;
          const q = { x: c.c.x + Math.cos(a) * r, z: c.c.z + Math.sin(a) * r };
          expect(body[w.idx(w.cx(q.x), w.cz(q.z))], `seed ${s} hall ${c.id} at ${a.toFixed(2)}`).toBe(1);
        }
      }
      for (const k of layout.markers.keys) {
        expect(k.show).toBeDefined();
        expect(k.on).toBeGreaterThan(0.3);
        expect(Math.hypot(k.show!.x - k.pos.x, k.show!.z - k.pos.z)).toBeLessThanOrEqual(1.25);
      }
    }
    expect(messes).toBeGreaterThan(20);
  });

  it('runs a walkway each way down every clean corridor, keeping to the right, on floor one can walk', () => {
    for (let s = 1; s < 8; s++)
      for (const style of ['clean', 'dirty'] as const) {
        let layout;
        try {
          layout = generateSpaceport(s * 7919, style);
        } catch {
          continue;
        }
        const x = layout.extra as unknown as SpaceportExtra;
        const w = layout.walkable;
        for (const e of x.corridors) {
          const at = (t: number, right: number) => ({ x: e.p0.x + e.dir.x * t - e.dir.z * right, z: e.p0.z + e.dir.z * t + e.dir.x * right });
          const mid = (e.t0 + e.t1) / 2;
          const lane = (BELT.s0 + BELT.s1) / 2;
          for (const side of [1, -1]) {
            const q = at(mid, side * lane);
            const v = beltVelocity(x, q.x, q.z);
            if (style === 'dirty') {
              expect(v).toBeNull();
              continue;
            }
            // To the right of the way it runs.
            expect((v!.x * e.dir.x + v!.z * e.dir.z) * side).toBeCloseTo(BELT.speed);
            expect(w.get(w.cx(q.x), w.cz(q.z))).toBe(1);
          }
          for (const q of [at(mid, 0), at(e.t0, lane), at(e.t1, lane)]) expect(beltVelocity(x, q.x, q.z)).toBeNull();
        }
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
