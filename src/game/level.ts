import type * as THREE from 'three';
import type { StageLayout, Vec2 } from '../gen/types';
import { buildCanal } from './canalBuilder';
import { buildDesert } from './desertBuilder';
import { buildHotel } from './hotelBuilder';
import { buildIslamic } from './islamicBuilder';
import { buildMuseum } from './museumBuilder';
import { buildOffice } from './officeBuilder';
import { buildPalace } from './palaceBuilder';
import { buildRoom, type RoomScreens } from './roomBuilder';
import { buildSpaceport } from './spaceportBuilder';
import { buildTrain } from './trainBuilder';

/** What a theme builder hands the game (pipeline step 5: 3D化). */
export interface BuiltLevel {
  group: THREE.Group;
  background: THREE.Color;
  fog: { color: THREE.Color; near: number; far: number } | null;
  /** Gradient sky dome colours (hex); none = plain background. */
  sky?: { zenith: number; horizon: number };
  /** Scenery at infinity (stars, a planet): kept centred on the camera, drawn behind everything. */
  backdrop?: THREE.Object3D;
  /** Per-frame animation (scrolling signs), given the game clock in seconds and the camera's position. */
  update?(time: number, eye: THREE.Vector3): void;
  /** Sky colours the level changes as it goes (the hotel suite's sunset); the dome follows them. */
  skyLive?: { zenith: THREE.Color; horizon: THREE.Color };
  /** Doors taller than this (frame included) are scaled down to fit under the ceiling. */
  maxDoorHeight?: number;
  /** The room at the end: the displays' canvases, drawn by the game. */
  screens?: RoomScreens;
  /** Key parts look lit from below in this colour (hex), so they show in a dark room. */
  keyUnderlight?: number;
  /** Velocity (m/s) of a moving walkway under a point; null or absent where the floor is still. */
  carryAt?(x: number, z: number): Vec2 | null;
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
    case 'spaceport':
      return buildSpaceport(layout);
    case 'office':
      return buildOffice(layout);
    case 'train':
      return buildTrain(layout);
    case 'room':
      return buildRoom(layout);
    default:
      throw new Error(`no 3D builder for theme ${layout.theme}`);
  }
}
