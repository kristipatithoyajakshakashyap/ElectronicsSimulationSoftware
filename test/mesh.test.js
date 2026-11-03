// Shape designer mesh editing: conversion, extrude, inset, subdivide, Catmull–Clark, merge, fill, delete, mirror, array.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fromGeometry, toGeometry, extrude, inset, subdivide, catmullClark, mergeAt, fill, deleteFaces, mirror, arrayMod, bounds, edges, vcount, faceNormal } from '../src/shapes/mesh.ts';

const cube = () => fromGeometry(new THREE.BoxGeometry(20, 20, 20));
const closed = (m) => { const c = new Map(); for (const f of m.f) for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; const k = a < b ? a + '_' + b : b + '_' + a; c.set(k, (c.get(k) || 0) + 1); } return [...c.values()].every((n) => n === 2); };
const top = (m) => m.f.findIndex((f) => faceNormal(m, f)[1] > 0.99);

test('a box becomes 8 vertices and 6 quads, closed', () => {
  const m = cube();
  assert.equal(vcount(m), 8); assert.equal(m.f.length, 6); assert.ok(m.f.every((f) => f.length === 4)); assert.ok(closed(m)); assert.equal(edges(m).length, 12);
});
test('extrude the top face 10 mm: 12 vertices, 10 faces, still closed, 30 mm tall', () => {
  const r = extrude(cube(), [top(cube())], 10);
  assert.equal(vcount(r.mesh), 12); assert.equal(r.mesh.f.length, 10); assert.ok(closed(r.mesh));
  const b = bounds(r.mesh); assert.ok(Math.abs(b.hi[1] - 20) < 1e-6 && Math.abs(b.lo[1] + 10) < 1e-6);
});
test('inset the top face: 4 more vertices, 4 more faces, closed', () => {
  const r = inset(cube(), [top(cube())], 0.3);
  assert.equal(vcount(r.mesh), 12); assert.equal(r.mesh.f.length, 10); assert.ok(closed(r.mesh));
});
test('subdivide all: 24 quads, closed', () => { const m = subdivide(cube()); assert.equal(m.f.length, 24); assert.ok(closed(m)); });
test('subdivide one face: neighbours get the midpoints (no cracks)', () => { const m = subdivide(cube(), [top(cube())]); assert.ok(closed(m)); });
test('Catmull–Clark level 2: 96 quads, rounder (inside the box), closed', () => {
  const m = catmullClark(cube(), 2); assert.equal(m.f.length, 96); assert.ok(closed(m));
  const b = bounds(m); assert.ok(b.hi[0] < 10 && b.hi[0] > 5);
});
test('merge, delete, fill', () => {
  const c = cube();
  const del = deleteFaces(c, [top(c)]); assert.equal(del.f.length, 5); assert.ok(!closed(del));
  const t = c.f[top(c)];
  const filled = fill(del, t.map((i) => i)); assert.equal(filled.f.length, 6); assert.ok(closed(filled));
  const merged = mergeAt(c, t); assert.equal(vcount(merged), 5);   // a pyramid
  assert.ok(closed(merged));
});
test('mirror and array modifiers', () => {
  const half = fromGeometry(new THREE.BoxGeometry(10, 10, 10).translate(5, 0, 0));
  const m = mirror(half, 0); const b = bounds(m); assert.ok(Math.abs(b.lo[0] + 10) < 1e-6 && Math.abs(b.hi[0] - 10) < 1e-6);
  const a = arrayMod(cube(), 3, [30, 0, 0]); assert.equal(vcount(a), 24); assert.ok(Math.abs(bounds(a).hi[0] - 70) < 1e-6);
});
test('a cylinder converts and triangulates', () => {
  const m = fromGeometry(new THREE.CylinderGeometry(10, 10, 20, 16));
  const g = toGeometry(m, true); assert.ok(g.getAttribute('position').count > 0); assert.ok(closed(m));
});
