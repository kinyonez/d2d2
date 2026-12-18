import { describe, expect, it } from 'vitest';
import { generateStage } from '../src/gen/stage';
import { generateTrain, type TrainExtra } from '../src/gen/train';
import { validateLayout } from '../src/gen/validate';

const extraOf = (l: { extra: unknown }) => l.extra as TrainExtra;

describe('train generator', () => {
  it('is deterministic', () => {
    const a = generateStage(5, 3, 'train').layout;
    const b = generateStage(5, 3, 'train').layout;
    expect(Array.from(a.walkable.data)).toEqual(Array.from(b.walkable.data));
    expect(a.markers).toEqual(b.markers);
  });

  it('generates valid trains in both styles', () => {
    const styles = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const { layout, attempts } = generateStage(17, i, 'train');
      expect(validateLayout(layout).ok, `stage ${i}`).toBe(true);
      expect(attempts).toBeLessThan(4);
      styles.add(extraOf(layout).style);
    }
    expect(styles).toEqual(new Set(['orient', 'subway']));
  });

  it('couples 7–12 cars, entrance in the first, exit in the last, one key part in each of three cars', () => {
    for (const style of ['orient', 'subway'] as const)
      for (let s = 1; s < 40; s++) {
        const layout = generateTrain(s * 7919, style);
        const x = extraOf(layout);
        expect(x.cars.length).toBeGreaterThanOrEqual(7);
        expect(x.cars.length).toBeLessThanOrEqual(12);
        expect(layout.markers.entrance.pos.x).toBeLessThan(x.cars[0].x0 + 0.01);
        expect(layout.markers.exit.pos.x).toBeGreaterThan(x.cars[x.cars.length - 1].x0 + x.cars[x.cars.length - 1].length * 0.1 - 0.01);
        const carOf = (px: number) => x.cars.findIndex((c) => px >= c.x0 && px <= c.x0 + c.length * 0.1);
        const cars = layout.markers.keys.map((k) => carOf(k.pos.x));
        expect(cars.every((c) => c >= 0)).toBe(true);
        expect(new Set(cars).size).toBe(3);
        // Every part lies on something (a seat, a bed, a table, the counter).
        for (const k of layout.markers.keys) expect(k.on).toBeGreaterThan(0.4);
      }
  });

  it('runs one each of the dining, bar and lounge cars between sleeping cars of both classes', () => {
    for (let s = 1; s < 40; s++) {
      const kinds = extraOf(generateTrain(s * 104729, 'orient')).cars.map((c) => c.kind);
      for (const k of ['dining', 'bar', 'lounge'] as const) expect(kinds.filter((x) => x === k).length).toBe(1);
      expect(kinds).toContain('sleeper1');
      expect(kinds).toContain('sleeper2');
      expect(['sleeper1', 'sleeper2']).toContain(kinds[0]);
      expect(['sleeper1', 'sleeper2']).toContain(kinds[kinds.length - 1]);
    }
  });

  it('starts with a clear view down the corridor of the first Orient Express car', () => {
    for (let s = 1; s < 20; s++) {
      const { occluder: o, walkable: w, markers } = generateTrain(s * 31, 'orient');
      const { pos, angle } = markers.spawn;
      for (let t = 0; t < 10; t += 0.1) {
        const x = pos.x + Math.sin(angle) * t;
        const z = pos.z - Math.cos(angle) * t;
        expect(o.get(o.cx(x), o.cz(z), 1)).toBe(0);
        expect(w.get(w.cx(x), w.cz(z), 0)).toBe(1);
      }
    }
  });

  it('puts the subway parts on the benches', () => {
    for (let s = 1; s < 20; s++) {
      const layout = generateTrain(s * 31, 'subway');
      for (const k of layout.markers.keys) expect(k.on).toBeCloseTo(0.43);
    }
  });
});
