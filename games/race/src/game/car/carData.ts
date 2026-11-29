// Cars are data. A CLASS sets the physics (how it drives); a BODY sets the
// look and geometry. Later the admin panel will add bodies (a picture plus
// wheel positions and an outline); here they are drawn from simple shapes.

export interface CarClass {
  id: string;
  name: string;
  price: number; // coins to unlock (0 = starter car)
  upgradeBase: number; // cost of the first upgrade level
  enginePitch: number; // engine sound voice (lower = bigger engine)
  idleRpm: number;
  redline: number; // rpm where the gearbox runs out of revs
  mass: number; // chassis mass
  comY: number; // centre of mass, meters below chassis origin (y-down)
  gyration: number; // radius of gyration (m): lower = flips more easily
  wheelDensity: number;
  torque: number; // total wheel torque
  rearShare: number; // 0..1 share of torque on the rear wheel (1 = RWD, 0 = FWD)
  topSpeed: number; // m/s
  reverseSpeed: number; // m/s
  brakeTorque: number;
  rollResist: number; // coasting drag torque per wheel
  airTorque: number; // rotation control while airborne
  suspensionHz: number;
  suspensionDamping: number;
  grip: number; // tyre friction
  fuelCapacity: number;
  fuelUse: number; // per second at full throttle
  fuelIdle: number; // per second just running
  health: number;
  bodyHitScale: number; // multiplier on damage from body (not roof) hits
}

/** Path segments in meters: move, line, quadratic curve. */
export type Seg = ['M', number, number] | ['L', number, number] | ['Q', number, number, number, number];
type Pt = [number, number];
type Line = [y: number, x0: number, x1: number];

/** Everything needed to draw a body. Coordinates in meters, y down, car facing right. */
export interface BodyStyle {
  outline: Seg[];
  windows: Pt[][];
  pillars: [x: number, y: number, w: number, h: number][];
  belt: Line; // chrome strip under the windows
  shoulder: Line; // highlight along the shoulder
  crease: Line; // faint lower highlight
  seams: Seg[][];
  handles: Pt[];
  cladding?: number; // y where the dark lower trim starts
  headlight: Pt[];
  taillight: Pt[];
  mirror: Pt;
  grille: [x: number, y: number, w: number, h: number];
  fogLight: Pt;
  fuelCap: Pt;
  roofRails?: [x0: number, x1: number, y: number];
  roofRack?: [x0: number, x1: number, y: number];
  spoiler?: Pt[];
  spare?: [x: number, y: number, r: number];
  bullBar?: [x: number, yTop: number, yBottom: number];
  sideStep?: [x0: number, x1: number, y: number];
}

export interface CarBodyDef {
  id: string;
  classId: string;
  name: string;
  art: { left: number; top: number; right: number; bottom: number };
  wheelRadius: number;
  wheelRear: { x: number; y: number };
  wheelFront: { x: number; y: number };
  archRadius: number;
  /** Convex collision parts. "cabin" hits hurt more than "body" hits. */
  hull: { kind: 'body' | 'cabin'; points: Pt[] }[];
  tailpipe: { x: number; y: number };
  paint: { light: string; base: string; dark: string };
  style: BodyStyle;
}

export interface CarModel {
  cls: CarClass;
  body: CarBodyDef;
}

// ------------------------------------------------------------------ sedan

const SEDAN: CarModel = {
  cls: {
    id: 'sedan',
    name: 'Sedan',
    price: 1500,
    upgradeBase: 200,
    enginePitch: 1.18,
    idleRpm: 850,
    redline: 6800,
    mass: 8,
    comY: 0.06,
    gyration: 0.95,
    wheelDensity: 1.4,
    torque: 40,
    rearShare: 0.1,
    topSpeed: 21.5,
    reverseSpeed: 7,
    brakeTorque: 50,
    rollResist: 0.7,
    airTorque: 20,
    suspensionHz: 5,
    suspensionDamping: 0.55,
    grip: 1.0,
    fuelCapacity: 85,
    fuelUse: 2.6,
    fuelIdle: 0.35,
    health: 80,
    bodyHitScale: 1,
  },
  body: {
    id: 'blue-jay',
    classId: 'sedan',
    name: 'Blue Jay',
    art: { left: -2.24, top: -0.92, right: 2.24, bottom: 0.58 },
    wheelRadius: 0.36,
    wheelRear: { x: -1.38, y: 0.18 },
    wheelFront: { x: 1.4, y: 0.18 },
    archRadius: 0.44,
    hull: [
      { kind: 'body', points: [[-2.1, 0.18], [2.12, 0.18], [2.17, 0], [2.0, -0.24], [-2.1, -0.29], [-2.17, -0.02]] },
      { kind: 'cabin', points: [[-1.25, -0.26], [1.1, -0.26], [0.58, -0.8], [-0.6, -0.81]] },
    ],
    tailpipe: { x: -2.08, y: 0.15 },
    paint: { light: '#62b8ff', base: '#2f80ed', dark: '#1c4e9a' },
    style: {
      outline: [
        ['M', -2.08, 0.2],
        ['L', -2.16, 0.02],
        ['Q', -2.19, -0.16, -2.08, -0.28],
        ['L', -1.55, -0.35],
        ['L', -1.2, -0.39],
        ['Q', -0.86, -0.78, -0.55, -0.82],
        ['L', 0.25, -0.83],
        ['Q', 0.45, -0.82, 0.6, -0.72],
        ['L', 1.0, -0.42],
        ['Q', 1.1, -0.36, 1.3, -0.34],
        ['L', 1.98, -0.25],
        ['Q', 2.16, -0.21, 2.17, -0.05],
        ['L', 2.16, 0.08],
        ['Q', 2.14, 0.2, 2.0, 0.2],
      ],
      windows: [
        [[-1.06, -0.42], [-0.8, -0.68], [-0.55, -0.76], [-0.12, -0.77], [-0.12, -0.42]],
        [[0.0, -0.42], [0.0, -0.77], [0.24, -0.78], [0.47, -0.71], [0.9, -0.42]],
      ],
      pillars: [[-0.13, -0.78, 0.14, 0.37]],
      belt: [-0.41, -1.08, 0.92],
      shoulder: [-0.31, -2.04, 1.98],
      crease: [-0.04, -2.1, 2.1],
      seams: [
        [['M', -0.06, -0.41], ['L', -0.06, 0.04]],
        [['M', 0.92, -0.42], ['Q', 0.97, -0.2, 0.9, 0.04]],
        [['M', -1.0, -0.41], ['L', -1.0, 0.04]],
      ],
      handles: [[0.3, -0.31], [-0.78, -0.31]],
      cladding: 0.12,
      headlight: [[1.94, -0.23], [2.15, -0.18], [2.17, -0.07], [2.0, -0.09]],
      taillight: [[-2.17, -0.27], [-2.02, -0.3], [-2.0, -0.13], [-2.18, -0.11]],
      mirror: [0.82, -0.42],
      grille: [2.0, -0.02, 0.17, 0.1],
      fogLight: [2.1, 0.13],
      fuelCap: [-1.56, -0.2],
      spoiler: [[-2.12, -0.28], [-1.86, -0.32], [-1.84, -0.38], [-2.13, -0.34]],
    },
  },
};

// -------------------------------------------------------------- crossover

const CROSSOVER: CarModel = {
  cls: {
    id: 'crossover',
    name: 'Crossover',
    price: 0,
    upgradeBase: 250,
    enginePitch: 1,
    idleRpm: 900,
    redline: 6200,
    mass: 10,
    comY: 0.05,
    gyration: 0.95,
    wheelDensity: 1.6,
    torque: 52,
    rearShare: 0.55,
    topSpeed: 19,
    reverseSpeed: 7,
    brakeTorque: 60,
    rollResist: 0.9,
    airTorque: 26,
    suspensionHz: 4.2,
    suspensionDamping: 0.62,
    grip: 1.05,
    fuelCapacity: 100,
    fuelUse: 3.4,
    fuelIdle: 0.45,
    health: 100,
    bodyHitScale: 1,
  },
  body: {
    id: 'red-fox',
    classId: 'crossover',
    name: 'Red Fox',
    art: { left: -2.1, top: -1.16, right: 2.12, bottom: 0.82 },
    wheelRadius: 0.44,
    wheelRear: { x: -1.25, y: 0.32 },
    wheelFront: { x: 1.27, y: 0.32 },
    archRadius: 0.53,
    hull: [
      { kind: 'body', points: [[-1.95, 0.28], [1.96, 0.28], [2.02, 0.04], [1.9, -0.3], [-1.96, -0.3], [-2.02, -0.04]] },
      { kind: 'cabin', points: [[-1.92, -0.3], [1.2, -0.3], [0.62, -0.98], [-1.68, -1.0]] },
    ],
    tailpipe: { x: -1.92, y: 0.25 },
    paint: { light: '#ff7d5c', base: '#e8443a', dark: '#a92c25' },
    style: {
      outline: [
        ['M', -1.93, 0.3],
        ['L', -1.99, 0.08],
        ['Q', -2.05, -0.12, -1.97, -0.32],
        ['L', -1.86, -0.66],
        ['Q', -1.8, -0.98, -1.52, -1.0],
        ['L', 0.36, -1.03],
        ['Q', 0.56, -1.03, 0.68, -0.95],
        ['L', 1.16, -0.47],
        ['Q', 1.24, -0.4, 1.42, -0.38],
        ['L', 1.86, -0.31],
        ['Q', 2.04, -0.27, 2.05, -0.08],
        ['L', 2.04, 0.16],
        ['Q', 2.02, 0.3, 1.88, 0.3],
      ],
      windows: [
        [[-1.74, -0.42], [-1.66, -0.8], [-1.48, -0.92], [-0.36, -0.93], [-0.36, -0.42]],
        [[-0.22, -0.42], [-0.22, -0.92], [0.38, -0.94], [0.56, -0.89], [1.0, -0.45], [0.98, -0.42]],
      ],
      pillars: [[-0.37, -0.94, 0.16, 0.53]],
      belt: [-0.41, -1.74, 1.0],
      shoulder: [-0.47, -1.84, 1.12],
      crease: [-0.06, -1.95, 2.0],
      seams: [
        [['M', -0.29, -0.41], ['L', -0.29, 0.1]],
        [['M', 0.99, -0.42], ['Q', 1.04, -0.15, 0.96, 0.1]],
        [['M', -1.12, -0.41], ['L', -1.12, 0.1]],
      ],
      handles: [[0.42, -0.33], [-0.72, -0.33]],
      cladding: 0.1,
      headlight: [[1.78, -0.28], [2.03, -0.23], [2.05, -0.1], [1.86, -0.13]],
      taillight: [[-2.0, -0.31], [-1.89, -0.33], [-1.87, -0.12], [-2.01, -0.1]],
      mirror: [0.9, -0.45],
      grille: [1.86, -0.01, 0.2, 0.12],
      fogLight: [1.97, 0.19],
      fuelCap: [-1.6, -0.22],
      roofRails: [-1.42, 0.3, -1.11],
    },
  },
};

// -------------------------------------------------------------------- SUV

const SUV: CarModel = {
  cls: {
    id: 'suv',
    name: 'SUV',
    price: 5000,
    upgradeBase: 400,
    enginePitch: 0.86,
    idleRpm: 850,
    redline: 5600,
    mass: 13,
    comY: 0.1,
    gyration: 1.05,
    wheelDensity: 1.8,
    torque: 76,
    rearShare: 0.5,
    topSpeed: 18,
    reverseSpeed: 7,
    brakeTorque: 80,
    rollResist: 1.1,
    airTorque: 31,
    suspensionHz: 3.8,
    suspensionDamping: 0.6,
    grip: 1.15,
    fuelCapacity: 120,
    fuelUse: 3.8,
    fuelIdle: 0.5,
    health: 130,
    bodyHitScale: 0.9,
  },
  body: {
    id: 'moose',
    classId: 'suv',
    name: 'Moose',
    art: { left: -2.74, top: -1.36, right: 2.3, bottom: 0.96 },
    wheelRadius: 0.5,
    wheelRear: { x: -1.35, y: 0.42 },
    wheelFront: { x: 1.38, y: 0.42 },
    archRadius: 0.6,
    hull: [
      { kind: 'body', points: [[-2.12, 0.38], [2.08, 0.38], [2.22, 0.22], [2.2, -0.45], [-2.2, -0.45], [-2.2, 0.12]] },
      { kind: 'cabin', points: [[-2.16, -0.45], [1.32, -0.45], [0.84, -1.16], [-2.06, -1.19]] },
    ],
    tailpipe: { x: -2.12, y: 0.32 },
    paint: { light: '#86d977', base: '#3c9c4a', dark: '#256a31' },
    style: {
      outline: [
        ['M', -2.1, 0.38],
        ['L', -2.18, 0.12],
        ['L', -2.2, -0.36],
        ['L', -2.12, -1.08],
        ['Q', -2.08, -1.19, -1.95, -1.2],
        ['L', 0.62, -1.22],
        ['Q', 0.78, -1.21, 0.86, -1.13],
        ['L', 1.3, -0.56],
        ['Q', 1.36, -0.5, 1.5, -0.49],
        ['L', 2.02, -0.45],
        ['Q', 2.2, -0.43, 2.22, -0.25],
        ['L', 2.22, 0.22],
        ['Q', 2.2, 0.38, 2.04, 0.38],
      ],
      windows: [
        [[-2.0, -0.53], [-1.95, -1.06], [-1.5, -1.08], [-1.5, -0.53]],
        [[-1.37, -0.53], [-1.37, -1.09], [-0.31, -1.1], [-0.31, -0.53]],
        [[-0.18, -0.53], [-0.18, -1.1], [0.6, -1.11], [0.74, -1.07], [1.17, -0.57], [1.15, -0.53]],
      ],
      pillars: [
        [-1.51, -1.1, 0.15, 0.58],
        [-0.32, -1.11, 0.15, 0.59],
      ],
      belt: [-0.52, -2.0, 1.17],
      shoulder: [-0.59, -2.14, 1.3],
      crease: [-0.1, -2.18, 2.2],
      seams: [
        [['M', -0.25, -0.52], ['L', -0.25, 0.17]],
        [['M', 1.16, -0.53], ['Q', 1.21, -0.2, 1.13, 0.17]],
        [['M', -1.43, -0.52], ['L', -1.43, -0.1]],
      ],
      handles: [[0.48, -0.43], [-0.68, -0.43]],
      cladding: 0.17,
      headlight: [[1.98, -0.43], [2.2, -0.41], [2.21, -0.25], [2.0, -0.27]],
      taillight: [[-2.21, -0.62], [-2.12, -0.62], [-2.11, -0.22], [-2.21, -0.22]],
      mirror: [1.08, -0.57],
      grille: [2.04, -0.2, 0.18, 0.3],
      fogLight: [2.14, 0.25],
      fuelCap: [-1.78, -0.32],
      roofRails: [-1.88, 0.5, -1.29],
      spare: [-2.34, -0.1, 0.36],
    },
  },
};

// ---------------------------------------------------------------- big SUV

const BIG_SUV: CarModel = {
  cls: {
    id: 'bigsuv',
    name: 'Big SUV',
    price: 12000,
    upgradeBase: 600,
    enginePitch: 0.72,
    idleRpm: 750,
    redline: 5000,
    mass: 18,
    comY: 0.15,
    gyration: 1.2,
    wheelDensity: 2.0,
    torque: 118,
    rearShare: 0.5,
    topSpeed: 17,
    reverseSpeed: 6.5,
    brakeTorque: 110,
    rollResist: 1.4,
    airTorque: 42,
    suspensionHz: 3.4,
    suspensionDamping: 0.65,
    grip: 1.2,
    fuelCapacity: 160,
    fuelUse: 4.6,
    fuelIdle: 0.6,
    health: 190,
    bodyHitScale: 0.8,
  },
  body: {
    id: 'mammoth',
    classId: 'bigsuv',
    name: 'Mammoth',
    art: { left: -3.12, top: -1.7, right: 2.78, bottom: 1.18 },
    wheelRadius: 0.6,
    wheelRear: { x: -1.55, y: 0.53 },
    wheelFront: { x: 1.6, y: 0.53 },
    archRadius: 0.71,
    hull: [
      { kind: 'body', points: [[-2.42, 0.48], [2.4, 0.48], [2.52, 0.3], [2.5, -0.59], [-2.5, -0.59], [-2.5, 0.2]] },
      { kind: 'cabin', points: [[-2.46, -0.59], [1.48, -0.59], [0.98, -1.41], [-2.36, -1.45]] },
    ],
    tailpipe: { x: -2.42, y: 0.44 },
    paint: { light: '#ffffff', base: '#e6eaf0', dark: '#a9b2bf' },
    style: {
      outline: [
        ['M', -2.4, 0.5],
        ['L', -2.48, 0.22],
        ['L', -2.5, -0.4],
        ['L', -2.44, -1.33],
        ['Q', -2.4, -1.45, -2.26, -1.46],
        ['L', 0.74, -1.48],
        ['Q', 0.92, -1.47, 1.0, -1.39],
        ['L', 1.46, -0.73],
        ['Q', 1.52, -0.65, 1.68, -0.64],
        ['L', 2.3, -0.59],
        ['Q', 2.5, -0.57, 2.52, -0.37],
        ['L', 2.52, 0.32],
        ['Q', 2.5, 0.5, 2.32, 0.5],
      ],
      windows: [
        [[-2.3, -0.67], [-2.26, -1.33], [-1.74, -1.35], [-1.74, -0.67]],
        [[-1.6, -0.67], [-1.6, -1.35], [-0.36, -1.36], [-0.36, -0.67]],
        [[-0.22, -0.67], [-0.22, -1.36], [0.72, -1.37], [0.88, -1.32], [1.33, -0.71], [1.31, -0.67]],
      ],
      pillars: [
        [-1.75, -1.36, 0.16, 0.7],
        [-0.37, -1.37, 0.16, 0.71],
      ],
      belt: [-0.66, -2.3, 1.33],
      shoulder: [-0.73, -2.44, 1.46],
      crease: [-0.12, -2.48, 2.5],
      seams: [
        [['M', -0.29, -0.66], ['L', -0.29, 0.22]],
        [['M', 1.32, -0.67], ['Q', 1.37, -0.25, 1.29, 0.22]],
        [['M', -1.67, -0.66], ['L', -1.67, -0.12]],
      ],
      handles: [[0.54, -0.56], [-0.78, -0.56]],
      cladding: 0.22,
      headlight: [[2.28, -0.57], [2.5, -0.55], [2.51, -0.37], [2.3, -0.39]],
      taillight: [[-2.51, -0.78], [-2.42, -0.78], [-2.41, -0.3], [-2.51, -0.3]],
      mirror: [1.24, -0.72],
      grille: [2.32, -0.32, 0.2, 0.44],
      fogLight: [2.44, 0.35],
      fuelCap: [-2.02, -0.44],
      roofRack: [-2.2, 0.6, -1.5],
      spare: [-2.66, -0.2, 0.42],
      bullBar: [2.66, -0.42, 0.42],
      sideStep: [-0.8, 0.86, 0.46],
    },
  },
};

/** Garage order: smallest to biggest. */
export const CARS: CarModel[] = [SEDAN, CROSSOVER, SUV, BIG_SUV];
export const STARTER_CAR = CROSSOVER.cls.id;

export function getCar(id: string): CarModel {
  return CARS.find((c) => c.cls.id === id) ?? CROSSOVER;
}
