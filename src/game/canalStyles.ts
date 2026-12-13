import type { CanalStyle } from '../gen/canal';
import type { TextureKind } from './ps1';

/**
 * Colour and material per canal-city style, after real water towns:
 * - venice: lime-plastered brick in ochre, terracotta, salmon and Venetian red, Istrian stone trim,
 *   green shutters, terracotta hip roofs, grey trachyte paving, stepped stone bridges;
 * - chinese: a Jiangnan water town — whitewashed walls with a grey damp band, dark timber
 *   lattice windows and shopfronts, dark grey tile roofs with upturned ridges, red lanterns,
 *   granite slabs, arched stone bridges, flights of steps up to a level top, low balustrades;
 * - levant: limestone and sandstone houses, carved wooden oriels, arched openings with
 *   blue-painted doors and tile bands, flat roofs and a few domes, low stone bridges.
 */
export interface CanalLook {
  walls: number[];
  wallTex: TextureKind;
  wallTexSize: number;
  /** Stone or timber dressings: window surrounds, cornices, string courses. */
  trim: number;
  trimTex: TextureKind;
  /** Base band of each wall (damp, stone footing). */
  plinth: number;
  plinthHeight: number;
  glass: number;
  /** Doors, shutters, lattice, oriels. */
  wood: number;
  shutters: number | null;
  accent: number;
  roof: number;
  roofKind: 'hip' | 'gable' | 'flat';
  domes: number[];
  paving: number;
  pavingTex: TextureKind;
  bank: number;
  bridge: {
    stone: number;
    rise: number;
    steps: boolean;
    /** 'hump': smooth parabola; 'flat-top': straight flights up to a level top over the arch crown. */
    profile: 'hump' | 'flat-top';
    rail: 'wall' | 'balustrade' | 'parapet';
  };
  lanterns: number | null;
  sky: { zenith: number; horizon: number };
  light: { sky: number; ground: number; sun: number };
}

export const CANAL_LOOKS: Record<CanalStyle, CanalLook> = {
  venice: {
    walls: [0xc8794f, 0xd9a066, 0xe3b28c, 0xb5523b, 0xe8d5b0, 0xd98f7a, 0xcfa47a, 0xe0c08a],
    wallTex: 'stucco',
    wallTexSize: 3,
    trim: 0xebe5d6,
    trimTex: 'limestone',
    plinth: 0xd8d2c4,
    plinthHeight: 0.5,
    glass: 0x2c3440,
    wood: 0x5a3a24,
    shutters: 0x3f6b45,
    accent: 0xebe5d6,
    roof: 0xb35a3a,
    roofKind: 'hip',
    domes: [],
    paving: 0x9c9890,
    pavingTex: 'setts',
    bank: 0xb3ab9e,
    bridge: { stone: 0xd9d2c4, rise: 1.1, steps: true, profile: 'hump', rail: 'wall' },
    lanterns: null,
    sky: { zenith: 0x5b97cf, horizon: 0xdfe6ea },
    light: { sky: 0xe8f0ff, ground: 0xc8b090, sun: 0xfff0d8 },
  },
  chinese: {
    walls: [0xf1efe8, 0xece8de, 0xe6e2d6, 0xf3f1ea],
    wallTex: 'plaster',
    wallTexSize: 2.5,
    trim: 0x3b2a20,
    trimTex: 'wood',
    plinth: 0x6f7270,
    plinthHeight: 0.9,
    glass: 0x2a2622,
    wood: 0x4a2e1e,
    shutters: null,
    accent: 0x8c2a1e,
    roof: 0x3c3f45,
    roofKind: 'gable',
    domes: [],
    paving: 0x8e8f8c,
    pavingTex: 'setts',
    bank: 0x8a8b88,
    bridge: { stone: 0xb9b4a8, rise: 1.8, steps: true, profile: 'flat-top', rail: 'balustrade' },
    lanterns: 0xc8281e,
    sky: { zenith: 0x7ea6c8, horizon: 0xe2e6e4 },
    light: { sky: 0xeef4ff, ground: 0xa8a89c, sun: 0xfff6e6 },
  },
  levant: {
    walls: [0xd8c3a0, 0xcdb38c, 0xe2d2b4, 0xc9a97f, 0xe6d9bf],
    wallTex: 'limestone',
    wallTexSize: 3,
    trim: 0xe9dfca,
    trimTex: 'limestone',
    plinth: 0xb9a582,
    plinthHeight: 0.6,
    glass: 0x2a2a30,
    wood: 0x6b4a2e,
    shutters: null,
    accent: 0x2b6c9e,
    roof: 0xd8c3a0,
    roofKind: 'flat',
    domes: [0x3a9a9a, 0xe6d9bf, 0x2b6c9e],
    paving: 0xc9b48f,
    pavingTex: 'setts',
    bank: 0xbfa985,
    bridge: { stone: 0xcdb894, rise: 0.6, steps: false, profile: 'hump', rail: 'parapet' },
    lanterns: null,
    sky: { zenith: 0x4f8fd0, horizon: 0xe8e0d0 },
    light: { sky: 0xf0f4ff, ground: 0xd0b890, sun: 0xfff0d0 },
  },
};
