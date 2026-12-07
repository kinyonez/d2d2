import type * as THREE from 'three';
import type { StageLayout } from '../gen/types';
import { buildCanal } from './canalBuilder';
import { buildDesert } from './desertBuilder';
import { buildHotel } from './hotelBuilder';
import { buildIslamic } from './islamicBuilder';
import { buildMuseum } from './museumBuilder';
import { buildPalace } from './palaceBuilder';

/** What a theme builder hands the game (pipeline step 5: 3D化). */
export interface BuiltLevel {
  group: THREE.Group;
  background: THREE.Color;
  fog: { color: THREE.Color; near: number; far: number } | null;
  /** Gradient sky dome colours (hex); none = plain background. */
  sky?: { zenith: number; horizon: number };
  /** Doors taller than this (frame included) are scaled down to fit under the ceiling. */
  maxDoorHeight?: number;
  /** Floor height under a point, matching the drawn ground. */
  groundAt(x: number, z: number): number;
  dispose(): void;
}

export function buildLevel(layout: StageLayout): BuiltLevel {
  switch (layout.theme) {
    case 'palace':
      return buildPalace(layout);
    case 'desert':
    case 'namib':
      return buildDesert(layout);
    case 'canal':
      return buildCanal(layout);
    case 'museum':
      return buildMuseum(layout);
    case 'islamic':
      return buildIslamic(layout);
    case 'hotel':
      return buildHotel(layout);
    default:
      throw new Error(`no 3D builder for theme ${layout.theme}`);
  }
}
