// Runtime-drawn canvas textures (silkscreen, breadboard faces, resistor bands). No image files needed.
import * as THREE from 'three';

/** Draws onto a 2D canvas of the given size (pixels). */
export type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

let maxAnisotropy = 8;
export const setMaxAnisotropy = (n: number) => { maxAnisotropy = n; };

/** Draw onto a new canvas and wrap it as a texture. `color` selects sRGB (albedo) vs linear (bump). */
export function canvasTexture(width: number, height: number, draw: Draw, { color = true, repeat = false }: { color?: boolean; repeat?: boolean } = {}): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext('2d')!;
  draw(ctx, canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  if (color) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Redraw an existing canvas texture in place. */
export function redraw(texture: THREE.CanvasTexture, draw: Draw) {
  const canvas = texture.image as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  draw(ctx, canvas.width, canvas.height);
  texture.needsUpdate = true;
}

export const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

/** Text centered at (x, y), optionally rotated (radians). */
export interface TextStyle { color?: string; weight?: number | string; rotate?: number; align?: CanvasTextAlign; baseline?: CanvasTextBaseline }
export function text(ctx: CanvasRenderingContext2D, str: string, x: number, y: number, size: number, { color = '#fff', weight = 600, rotate = 0, align = 'center', baseline = 'middle' }: TextStyle = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotate);
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, 0, 0);
  ctx.restore();
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
