import Phaser from 'phaser';
import { meterTexture } from '../art/textures';
import type { CarBodyDef } from './carData';
import { drawBody, drawUnder, drawWheel } from './carDraw';

// Turns a car body into three Phaser textures: underbody, wheel and body.
// Later, an admin-uploaded picture replaces the "body" texture; wheel
// positions and the collision hull still come from the CarBodyDef data.

export interface CarTextures {
  body: string;
  under: string;
  wheel: string;
}

export function makeCarTextures(scene: Phaser.Scene, def: CarBodyDef, texScale: number): CarTextures {
  const pad = 0.06;
  const { left, top, right, bottom } = def.art;
  const w = right - left + pad * 2;
  const h = bottom - top + pad * 2;
  const keys = { body: `car-${def.id}`, under: `car-${def.id}-under`, wheel: `car-${def.id}-wheel` };
  meterTexture(scene, keys.body, w, h, -left + pad, -top + pad, texScale, (c) => drawBody(c, def));
  meterTexture(scene, keys.under, w, h, -left + pad, -top + pad, texScale, (c) => drawUnder(c, def));
  const d = (def.wheelRadius + 0.02) * 2;
  meterTexture(scene, keys.wheel, d, d, d / 2, d / 2, texScale, (c) => drawWheel(c, def.wheelRadius, def.paint.base));
  return keys;
}
