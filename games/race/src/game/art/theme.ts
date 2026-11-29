// A theme pack: everything that makes a place look and feel different.
// Levels pick a theme; several levels can share one.

export type LayerKind = 'mountains' | 'hills' | 'city' | 'canopy' | 'sea' | 'islands' | 'cloudsea' | 'stars';

export interface BackdropLayer {
  kind: LayerKind;
  top: string; // colour near the top / ridge
  bottom: string; // colour at the base
  heightFrac: number; // layer height, as a fraction of screen height
  baseFrac: number; // screen y of the layer's base, as a fraction of screen height
  px: number; // horizontal parallax (0 = fixed, 1 = moves with the world)
  py: number; // vertical parallax
  seed: number;
  snow?: boolean; // mountains: snowy peaks
  trees?: string; // hills: tiny round trees on the ridge
  palms?: string; // hills: tiny palm trees on the ridge
  windows?: string[]; // city: lit window colours
  windowChance?: number; // city: share of windows that are lit
  roofs?: ('flat' | 'antenna' | 'spire' | 'dome' | 'stepped')[]; // city
  accent?: string; // sea: wave highlights; islands: grass; city: neon signs
}

export type Surface = 'grass' | 'asphalt' | 'sand' | 'cloud';

export interface GroundStyle {
  surface: Surface;
  top: number;
  topLight: number;
  topDark: number;
  line?: number; // asphalt lane markings
  layers: { from: number; to: number | null; color: number }[]; // underground bands, meters below the surface
  specks: number[]; // pebbles, shells...
  flowers?: number[];
}

export interface Theme {
  id: string;
  name: string;
  sky: string[]; // gradient stops, top to horizon
  sun: { x: number; y: number; core: string; glow: string; size?: number; moon?: boolean };
  cloudCount: number;
  cloudColors?: [string, string]; // [light, shade]
  layers: BackdropLayer[];
  ground: GroundStyle;
  props: Record<string, number>; // prop texture -> how often it appears
  dust: 'dust' | 'sand' | 'mud' | 'cloudpuff' | 'smoke'; // particle texture kicked up by the wheels
  gravity: number; // m/s^2
  friction: number; // ground grip
}

export const VALLEY: Theme = {
  id: 'valley',
  name: 'Mountain valley',
  sky: ['#2f8fdc', '#7cc6fa', '#d6f0ff', '#fdf6e3'],
  sun: { x: 0.8, y: 0.2, core: '#fffdf0', glow: 'rgba(255, 233, 160, 0.55)' },
  cloudCount: 7,
  layers: [
    { kind: 'mountains', top: '#d3e2f4', bottom: '#a9c2df', heightFrac: 0.42, baseFrac: 0.66, snow: true, px: 0.035, py: 0.02, seed: 11 },
    { kind: 'mountains', top: '#9cc0d2', bottom: '#7ea7b8', heightFrac: 0.3, baseFrac: 0.68, px: 0.09, py: 0.045, seed: 23 },
    { kind: 'hills', top: '#8ccb7c', bottom: '#5c9d55', heightFrac: 0.2, baseFrac: 0.7, trees: '#4b8746', px: 0.2, py: 0.09, seed: 37 },
  ],
  ground: {
    surface: 'grass',
    top: 0x67bd45,
    topLight: 0xa8e46c,
    topDark: 0x3c8a33,
    layers: [
      { from: 0.26, to: null, color: 0x9b6533 },
      { from: 1.35, to: 1.7, color: 0x84552b },
      { from: 2.6, to: null, color: 0x84552b },
      { from: 3.55, to: 3.95, color: 0x6b4423 },
      { from: 5.1, to: null, color: 0x6b4423 },
    ],
    specks: [0xb47d48, 0x7a4c24, 0xc69060, 0x8e5d31],
    flowers: [0xffffff, 0xffe066, 0xff8fab, 0xb5a7ff],
  },
  props: { tree: 3, tree2: 2, pine: 2, bush: 3, rock: 1 },
  dust: 'dust',
  gravity: 12,
  friction: 0.9,
};

export const CITY_NIGHT: Theme = {
  id: 'city-night',
  name: 'City at night',
  sky: ['#0a0f2c', '#18224f', '#36357a', '#7c4f92'],
  sun: { x: 0.78, y: 0.18, core: '#f4f2ff', glow: 'rgba(180, 190, 255, 0.35)', size: 0.4, moon: true },
  cloudCount: 0,
  layers: [
    { kind: 'stars', top: '#ffffff', bottom: '#ffffff', heightFrac: 0.62, baseFrac: 0.62, px: 0.01, py: 0.005, seed: 5 },
    {
      kind: 'city',
      top: '#2b3164',
      bottom: '#22285a',
      heightFrac: 0.44,
      baseFrac: 0.68,
      windows: ['#ffd27a'],
      windowChance: 0.14,
      roofs: ['antenna', 'spire', 'flat', 'flat'],
      px: 0.035,
      py: 0.02,
      seed: 41,
    },
    {
      kind: 'city',
      top: '#1f2449',
      bottom: '#1a1e3e',
      heightFrac: 0.36,
      baseFrac: 0.72,
      windows: ['#ffe08a', '#fff1c4'],
      windowChance: 0.26,
      roofs: ['flat', 'antenna', 'stepped'],
      px: 0.09,
      py: 0.045,
      seed: 43,
    },
    {
      kind: 'city',
      top: '#151935',
      bottom: '#11142c',
      heightFrac: 0.26,
      baseFrac: 0.76,
      windows: ['#ffe08a', '#7ff3ff', '#ff8ad8'],
      windowChance: 0.34,
      roofs: ['flat', 'flat', 'antenna'],
      accent: '#ff4fd8',
      px: 0.2,
      py: 0.09,
      seed: 47,
    },
  ],
  ground: {
    surface: 'asphalt',
    top: 0x3b3e47,
    topLight: 0x8a8f9c,
    topDark: 0x24262c,
    line: 0xf4f1e6,
    layers: [
      { from: 0.36, to: null, color: 0x5a5660 },
      { from: 1.1, to: 1.35, color: 0x4b4851 },
      { from: 2.3, to: null, color: 0x403d46 },
      { from: 4.2, to: null, color: 0x35323b },
    ],
    specks: [0x726e78, 0x2e2c33],
  },
  props: { lamp: 4, building: 3, building2: 2, cone: 1, hydrant: 1 },
  dust: 'smoke',
  gravity: 12,
  friction: 1.05,
};

export const SEASIDE: Theme = {
  id: 'seaside',
  name: 'Seaside',
  sky: ['#1f8fe0', '#5cc0f5', '#bde9ff', '#fff3d6'],
  sun: { x: 0.24, y: 0.18, core: '#fffdf0', glow: 'rgba(255, 238, 170, 0.55)' },
  cloudCount: 5,
  layers: [
    { kind: 'mountains', top: '#a4cbb8', bottom: '#86b3a0', heightFrac: 0.36, baseFrac: 0.6, px: 0.03, py: 0.02, seed: 61 },
    { kind: 'sea', top: '#5cbcf0', bottom: '#1d76c2', heightFrac: 0.12, baseFrac: 0.68, accent: '#e2f6ff', px: 0.06, py: 0.03, seed: 63 },
    { kind: 'hills', top: '#f5dfa6', bottom: '#e4c482', heightFrac: 0.09, baseFrac: 0.72, palms: '#4f8f4a', px: 0.2, py: 0.09, seed: 67 },
  ],
  ground: {
    surface: 'sand',
    top: 0xf0d595,
    topLight: 0xfbeac0,
    topDark: 0xd8b36b,
    layers: [
      { from: 0.3, to: null, color: 0xe3c07d },
      { from: 1.2, to: 1.5, color: 0xd5ae6a },
      { from: 2.6, to: null, color: 0xcaa05d },
      { from: 4.5, to: null, color: 0xba9051 },
    ],
    specks: [0xffffff, 0xf7b8a6, 0xe6cf98, 0xc9a462],
  },
  props: { palm: 4, umbrella: 2, lifeguard: 1, surfboard: 1, rock: 1 },
  dust: 'sand',
  gravity: 12,
  friction: 0.8,
};

export const DESERT_CITY: Theme = {
  id: 'desert-city',
  name: 'Desert city',
  sky: ['#3a9be0', '#8ccff5', '#f1e7cd', '#f6d9a2'],
  sun: { x: 0.72, y: 0.16, core: '#fffbe6', glow: 'rgba(255, 222, 150, 0.6)' },
  cloudCount: 2,
  layers: [
    {
      kind: 'city',
      top: '#bdbace',
      bottom: '#aaa8be',
      heightFrac: 0.52,
      baseFrac: 0.66,
      windows: ['#dfe7f2'],
      windowChance: 0.45,
      roofs: ['spire', 'antenna', 'flat', 'stepped', 'dome'],
      px: 0.035,
      py: 0.02,
      seed: 71,
    },
    { kind: 'hills', top: '#eccb92', bottom: '#dfb77b', heightFrac: 0.15, baseFrac: 0.7, px: 0.09, py: 0.045, seed: 73 },
    { kind: 'hills', top: '#f1d199', bottom: '#e3bc7e', heightFrac: 0.11, baseFrac: 0.74, palms: '#6f8a44', px: 0.2, py: 0.09, seed: 79 },
  ],
  ground: {
    surface: 'sand',
    top: 0xeec27a,
    topLight: 0xfadca1,
    topDark: 0xd6a159,
    layers: [
      { from: 0.3, to: null, color: 0xe0b06a },
      { from: 1.3, to: 1.6, color: 0xd09f5b },
      { from: 2.8, to: null, color: 0xc39052 },
      { from: 4.6, to: null, color: 0xb18047 },
    ],
    specks: [0xc98e4c, 0xf3d29a, 0xa87640],
  },
  props: { datepalm: 4, lamp: 2, sandhouse: 2, rock: 1 },
  dust: 'sand',
  gravity: 12,
  friction: 0.78,
};

export const JUNGLE: Theme = {
  id: 'jungle',
  name: 'Rainforest',
  sky: ['#5aa995', '#9bd2b4', '#e1f1d0', '#f3efc8'],
  sun: { x: 0.8, y: 0.2, core: '#fffbe6', glow: 'rgba(255, 245, 190, 0.5)' },
  cloudCount: 4,
  layers: [
    { kind: 'hills', top: '#93c29d', bottom: '#7aae88', heightFrac: 0.36, baseFrac: 0.64, px: 0.035, py: 0.02, seed: 81 },
    { kind: 'canopy', top: '#4f8f4f', bottom: '#3c7741', heightFrac: 0.3, baseFrac: 0.7, px: 0.09, py: 0.045, seed: 83 },
    { kind: 'canopy', top: '#2f6f3a', bottom: '#245b30', heightFrac: 0.22, baseFrac: 0.75, px: 0.2, py: 0.09, seed: 89 },
  ],
  ground: {
    surface: 'grass',
    top: 0x3f9040,
    topLight: 0x76c455,
    topDark: 0x2a6a2c,
    layers: [
      { from: 0.26, to: null, color: 0x5c3c22 },
      { from: 1.3, to: 1.65, color: 0x4d321d },
      { from: 2.5, to: null, color: 0x4d321d },
      { from: 3.5, to: 3.9, color: 0x3f2817 },
      { from: 5.0, to: null, color: 0x3f2817 },
    ],
    specks: [0x6e4c2d, 0x3a2414, 0x7d5a35],
    flowers: [0xff5a7a, 0xffd166, 0xff8c42],
  },
  props: { jtree: 4, fern: 3, palm: 2, mossrock: 1 },
  dust: 'mud',
  gravity: 12,
  friction: 0.62,
};

export const SKY: Theme = {
  id: 'sky',
  name: 'Sky islands',
  sky: ['#36287a', '#8659b6', '#f19bb6', '#ffd6a4'],
  sun: { x: 0.5, y: 0.5, core: '#fff3d8', glow: 'rgba(255, 190, 150, 0.6)', size: 0.9 },
  cloudCount: 6,
  cloudColors: ['#fff1f6', '#f2b6cf'],
  layers: [
    { kind: 'islands', top: '#7b60a3', bottom: '#5c4685', accent: '#a7cf7c', heightFrac: 0.46, baseFrac: 0.56, px: 0.03, py: 0.02, seed: 91 },
    { kind: 'cloudsea', top: '#ffe2ed', bottom: '#f6c4d8', heightFrac: 0.22, baseFrac: 0.72, px: 0.06, py: 0.03, seed: 93 },
    { kind: 'cloudsea', top: '#fff5f9', bottom: '#fad8e6', heightFrac: 0.15, baseFrac: 0.8, px: 0.15, py: 0.07, seed: 97 },
  ],
  ground: {
    surface: 'cloud',
    top: 0xffffff,
    topLight: 0xffffff,
    topDark: 0xead9f2,
    layers: [
      { from: 0.32, to: null, color: 0xf4e8f8 },
      { from: 1.2, to: 1.5, color: 0xe9d8f3 },
      { from: 2.4, to: null, color: 0xdcc7ed },
      { from: 4.0, to: null, color: 0xcdb5e4 },
    ],
    specks: [0xffffff, 0xf7e2ff],
  },
  props: { puff: 4, island: 2, balloon: 1, crystal: 2 },
  dust: 'cloudpuff',
  gravity: 7,
  friction: 0.9,
};
