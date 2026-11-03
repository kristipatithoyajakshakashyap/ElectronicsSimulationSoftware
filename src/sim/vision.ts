// Computer vision for robot cameras. The Play area renders what the robot's camera sees (sim.camera.frame());
// these functions are the image operations the camera libraries use: OpenCV-style (cv2 on the Raspberry Pi:
// cvtColor, inRange, threshold, findContours, moments …) and an AI vision camera's built-in detectors
// (line tracking, colour recognition, object tracking — the API of HuskyLens-class cameras).

/** An image: BGR (3 channels, OpenCV order) or grey / mask (1 channel), rows top to bottom. */
export interface Img { w: number; h: number; ch: 1 | 3; data: Uint8Array }

export const blank = (w = 320, h = 240, ch: 1 | 3 = 3): Img => ({ w, h, ch, data: new Uint8Array(w * h * ch) });

/** The robot camera's current picture (BGR), or a black frame when no robot camera is in the Play area. */
export function grab(sim: any, w = 320, h = 240): Img {
  const f = sim?.camera?.frame?.(w, h);
  return f || blank(w, h);
}

export function toGray(img: Img): Img {
  if (img.ch === 1) return img;
  const out = blank(img.w, img.h, 1);
  for (let i = 0, j = 0; j < out.data.length; i += 3, j++) out.data[j] = Math.round(0.114 * img.data[i] + 0.587 * img.data[i + 1] + 0.299 * img.data[i + 2]);
  return out;
}
export function toBGR(img: Img): Img {
  if (img.ch === 3) return img;
  const out = blank(img.w, img.h, 3);
  for (let j = 0; j < img.data.length; j++) out.data[j * 3] = out.data[j * 3 + 1] = out.data[j * 3 + 2] = img.data[j];
  return out;
}
/** BGR → HSV with OpenCV ranges: H 0–180, S and V 0–255. */
export function toHSV(img: Img): Img {
  const out = blank(img.w, img.h, 3);
  for (let i = 0; i < img.data.length; i += 3) {
    const b = img.data[i] / 255, g = img.data[i + 1] / 255, r = img.data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d > 0) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    out.data[i] = Math.round(h * 30); out.data[i + 1] = Math.round(mx ? (d / mx) * 255 : 0); out.data[i + 2] = Math.round(mx * 255);
  }
  return out;
}
/** Swap R and B (RGB ↔ BGR). */
export function swapRB(img: Img): Img {
  if (img.ch === 1) return img;
  const out = { ...img, data: img.data.slice() };
  for (let i = 0; i < out.data.length; i += 3) { out.data[i] = img.data[i + 2]; out.data[i + 2] = img.data[i]; }
  return out;
}
/** 255 where every channel is within [lo, hi], else 0. */
export function inRange(img: Img, lo: number[], hi: number[]): Img {
  const out = blank(img.w, img.h, 1);
  for (let p = 0; p < out.data.length; p++) {
    let ok = true;
    for (let c = 0; c < img.ch && ok; c++) { const v = img.data[p * img.ch + c]; ok = v >= (lo[c] ?? 0) && v <= (hi[c] ?? 255); }
    out.data[p] = ok ? 255 : 0;
  }
  return out;
}
export const THRESH = { BINARY: 0, BINARY_INV: 1, TRUNC: 2, TOZERO: 3, TOZERO_INV: 4, OTSU: 8 };
export function threshold(img: Img, t: number, maxv: number, type: number): [number, Img] {
  const g = toGray(img), out = blank(g.w, g.h, 1);
  if (type & THRESH.OTSU) t = otsu(g);
  const kind = type & 7;
  for (let i = 0; i < g.data.length; i++) {
    const v = g.data[i], above = v > t;
    out.data[i] = kind === 0 ? (above ? maxv : 0) : kind === 1 ? (above ? 0 : maxv) : kind === 2 ? (above ? t : v) : kind === 3 ? (above ? v : 0) : (above ? 0 : v);
  }
  return [t, out];
}
function otsu(g: Img) {
  const hist = new Array(256).fill(0);
  for (const v of g.data) hist[v]++;
  const n = g.data.length;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sb = 0, wb = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wb += hist[i]; if (!wb) continue;
    const wf = n - wb; if (!wf) break;
    sb += i * hist[i];
    const mb = sb / wb, mf = (sum - sb) / wf, between = wb * wf * (mb - mf) ** 2;
    if (between > best) { best = between; t = i; }
  }
  return t;
}
/** Box blur (stands in for GaussianBlur / blur / medianBlur: same use, smoothing noise). */
export function blur(img: Img, k = 3): Img {
  const r = Math.max(1, Math.floor(k / 2)), out = blank(img.w, img.h, img.ch);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) for (let c = 0; c < img.ch; c++) {
    let s = 0, n = 0;
    for (let dy = -r; dy <= r; dy++) { const yy = y + dy; if (yy < 0 || yy >= img.h) continue; for (let dx = -r; dx <= r; dx++) { const xx = x + dx; if (xx < 0 || xx >= img.w) continue; s += img.data[(yy * img.w + xx) * img.ch + c]; n++; } }
    out.data[(y * img.w + x) * img.ch + c] = Math.round(s / n);
  }
  return out;
}
/** Region of interest: rows y0..y1, columns x0..x1 (end exclusive). */
export function crop(img: Img, y0: number, y1: number, x0: number, x1: number): Img {
  const clamp = (v: number, m: number) => Math.max(0, Math.min(m, v));
  y0 = clamp(y0, img.h); y1 = clamp(y1, img.h); x0 = clamp(x0, img.w); x1 = clamp(x1, img.w);
  const out = blank(Math.max(0, x1 - x0), Math.max(0, y1 - y0), img.ch);
  for (let y = 0; y < out.h; y++) out.data.set(img.data.subarray(((y0 + y) * img.w + x0) * img.ch, ((y0 + y) * img.w + x1) * img.ch), y * out.w * img.ch);
  return out;
}
export const countNonZero = (img: Img) => { let n = 0; for (let i = 0; i < img.data.length; i += img.ch) if (img.data[i]) n++; return n; };

/** A connected white region of a mask (what findContours returns, with its area and moments). */
export interface Blob { area: number; x0: number; y0: number; x1: number; y1: number; sx: number; sy: number; pts: [number, number][] }
/** Connected white regions (8-neighbour), largest first. */
export function findBlobs(mask: Img, minArea = 1): Blob[] {
  const { w, h } = mask, seen = new Uint8Array(w * h), out: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !mask.data[start * mask.ch]) continue;
    const b: Blob = { area: 0, x0: w, y0: h, x1: 0, y1: 0, sx: 0, sy: 0, pts: [] };
    stack.push(start); seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      b.area++; b.sx += x; b.sy += y;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (!seen[q] && mask.data[q * mask.ch]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (b.area >= minArea) {
      // The outline as the four corners of its bounding box (enough for drawContours / approxPolyDP uses here).
      b.pts = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
      out.push(b);
    }
  }
  return out.sort((a, c) => c.area - a.area);
}

// ---------------------------------------------------------------- AI vision camera (built-in detectors)
/** Colours an AI camera has "learned" by default (ID 1 red, 2 green, 3 blue, 4 yellow), as HSV ranges. */
export const LEARNED = [
  { id: 1, name: 'red', ranges: [[[0, 110, 70], [8, 255, 255]], [[170, 110, 70], [180, 255, 255]]] },
  { id: 2, name: 'green', ranges: [[[40, 90, 50], [85, 255, 255]]] },
  { id: 3, name: 'blue', ranges: [[[95, 110, 50], [130, 255, 255]]] },
  { id: 4, name: 'yellow', ranges: [[[18, 110, 90], [35, 255, 255]]] },
];
export interface Block { ID: number; xCenter: number; yCenter: number; width: number; height: number; command: number }
export interface Arrow { ID: number; xOrigin: number; yOrigin: number; xTarget: number; yTarget: number; command: number }

/** Colour recognition: one block per learned colour region (320 × 240 coordinates, like the camera). */
export function colorBlocks(img: Img): Block[] {
  const hsv = toHSV(img), out: Block[] = [];
  const minArea = Math.max(12, (img.w * img.h) / 2500);   // small: far objects are only a few pixels
  for (const c of LEARNED) {
    let mask = inRange(hsv, c.ranges[0][0], c.ranges[0][1]);
    for (const r of c.ranges.slice(1)) { const m2 = inRange(hsv, r[0], r[1]); for (let i = 0; i < mask.data.length; i++) mask.data[i] |= m2.data[i]; }
    for (const b of findBlobs(mask, minArea).slice(0, 3)) {
      out.push({ ID: c.id, xCenter: Math.round(b.sx / b.area), yCenter: Math.round(b.sy / b.area), width: b.x1 - b.x0 + 1, height: b.y1 - b.y0 + 1, command: 0x2a });
    }
  }
  return out.sort((a, b) => b.width * b.height - a.width * a.height);
}
/** Line tracking: the dark line's direction, from its centre near the bottom (origin) to its centre higher up (target). */
export function lineArrow(img: Img): Arrow | null {
  const g = toGray(img);
  // Dark tape only: Otsu splits the picture in two, but never call mid-tones (a wooden floor) the line.
  const [, mask] = threshold(g, Math.min(otsu(g), 90), 255, THRESH.BINARY_INV);
  const band = (y0: number, y1: number) => {
    let n = 0, sx = 0;
    for (let y = y0; y < y1; y++) for (let x = 0; x < g.w; x++) if (mask.data[y * g.w + x]) { n++; sx += x; }
    return n >= (y1 - y0) ? sx / n : null;   // at least a pixel per row: a thin tape seen from high up is 1–2 px wide
  };
  // Only a real line: dark pixels must be a minority of the picture.
  if (countNonZero(mask) > g.w * g.h * 0.6) return null;
  const bottom = band(Math.floor(g.h * 0.8), g.h), top = band(Math.floor(g.h * 0.35), Math.floor(g.h * 0.55));
  if (bottom === null && top === null) return null;
  const sx = 320 / g.w, sy = 240 / g.h;
  return { ID: 1, xOrigin: Math.round((bottom ?? top!) * sx), yOrigin: Math.round(g.h * 0.9 * sy), xTarget: Math.round((top ?? bottom!) * sx), yTarget: Math.round(g.h * 0.45 * sy), command: 0x2b };
}
