// Shared PBR materials. Parts reuse these so the GPU compiles each shader once.
import * as THREE from 'three';

const std = (color, roughness, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export const M = {
  tin: std(0xd9dde2, 0.28, 1.0),        // tinned leads, pins
  gold: std(0xe2b553, 0.22, 1.0),       // gold-plated header pins
  steel: std(0xc8ccd0, 0.35, 1.0),      // USB shell, crystal can
  steelDark: std(0x8d9196, 0.45, 1.0),
  copper: std(0xc77d48, 0.35, 1.0),
  blackPlastic: std(0x141416, 0.55),    // header housings, Dupont housings
  blackMatte: std(0x1d1d20, 0.8),
  blackGloss: std(0x0d0d0f, 0.3),
  chip: std(0x18181a, 0.6),             // IC epoxy
  socket: std(0x2a2b2e, 0.6),
  hole: std(0x050506, 0.9),
  whitePlastic: std(0xf1efe8, 0.6),
  creamPlastic: std(0xe7e2d3, 0.65),
  bluePlastic: std(0x2f63b8, 0.45),
  smdCap: std(0xb08a5a, 0.5),
  smdRes: std(0x161616, 0.5),
  solder: std(0xcfd3d6, 0.25, 1.0),
  pcbEdge: std(0x0f6f78, 0.7),
};

/** Lead/pin material used for markers and highlight states. */
export const HIGHLIGHT = new THREE.Color(0x35d0ff);
