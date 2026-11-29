import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type ImageKind = 'png' | 'jpeg' | 'webp';

export const IMAGE_TYPES: Record<string, ImageKind> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' };
const EXT: Record<ImageKind, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

/** What the file really is, from its first bytes. */
export function sniffImage(buf: Uint8Array): ImageKind | null {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Saves an image under a random name and returns its public URL. */
export async function saveImage(dir: string, data: Uint8Array, kind: ImageKind): Promise<string> {
  await mkdir(dir, { recursive: true });
  const name = `${randomBytes(16).toString('hex')}.${EXT[kind]}`;
  await writeFile(path.join(dir, name), data, { flag: 'wx' });
  return `/uploads/${name}`;
}
