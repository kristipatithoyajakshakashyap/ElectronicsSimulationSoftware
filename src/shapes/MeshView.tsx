// The shape designer's 3D viewport, Blender-style. Object mode: click a shape to select it, move / rotate / scale
// it with the gizmo. Edit mode: the selected shape's mesh as a cage of vertices, edges and faces; click (Shift to
// add) to select them, then move / rotate / scale the selection with the gizmo. Orbit with the left mouse on the
// background, zoom with the wheel.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { buildDesign, geometry, itemMesh, type Design, type ShapeItem } from './shapes.ts';
import { edges, selVerts, toGeometry, transformVerts, vcount, vert, type PolyMesh } from './mesh.ts';

export type Mode = 'object' | 'edit';
export type SelMode = 'vert' | 'edge' | 'face';
export type Gizmo = 'translate' | 'rotate' | 'scale';
interface Props {
  design: Design; sel: number; mode: Mode; selMode: SelMode; picked: number[]; gizmo: Gizmo; snap: boolean;
  onPickItem: (i: number) => void;
  onPick: (ids: number[], add: boolean) => void;
  onItem: (patch: Partial<ShapeItem>) => void;
  onMesh: (m: PolyMesh) => void;
}
const R = (d: number) => (d * Math.PI) / 180;
export const itemMatrix = (it: ShapeItem) => new THREE.Matrix4().compose(new THREE.Vector3(...it.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(R(it.rot[0]), R(it.rot[1]), R(it.rot[2]))), new THREE.Vector3(1, 1, 1));

export function MeshView(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const P = useRef(props);
  P.current = props;
  const T = useRef<any>(null);
  // ---------------------------------------------------------------- one-time setup
  useEffect(() => {
    const el = host.current!;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(r.domElement);
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(120, 200, 140); s.add(sun);
    s.add(new THREE.GridHelper(400, 40, 0x4d5b66, 0x2b343b));
    const axes = new THREE.AxesHelper(30); (axes.material as THREE.Material).depthTest = false; axes.renderOrder = 2; s.add(axes);
    const c = new THREE.PerspectiveCamera(40, 1, 1, 5000); c.position.set(160, 140, 200);
    const o = new OrbitControls(c, r.domElement); o.target.set(0, 30, 0); o.enableDamping = true;
    const tc = new TransformControls(c, r.domElement);
    s.add(tc.getHelper());
    const content = new THREE.Group(); s.add(content);
    const pivot = new THREE.Object3D(); s.add(pivot);
    const t: any = { r, s, c, o, tc, content, pivot, raf: 0, proxies: [] as THREE.Mesh[], cage: null as THREE.Mesh | null, start: null as any };
    T.current = t;
    tc.addEventListener('dragging-changed', (e: any) => { o.enabled = !e.value; });
    // Gizmo drags: live preview, committed on release.
    tc.addEventListener('mouseDown', () => {
      const p = P.current, it = p.design.items[p.sel];
      if (!it) return;
      t.start = { matrix: pivot.matrixWorld.clone(), mesh: it.mesh ? structuredClone(it.mesh) : null, item: structuredClone(it) };
    });
    tc.addEventListener('objectChange', () => {
      const p = P.current, it = p.design.items[p.sel];
      if (!it || !t.start) return;
      if (p.mode === 'edit' && t.start.mesh) {
        const live = liveMesh();
        if (live && t.cage) { const g = toGeometry(live); t.cage.geometry.dispose(); t.cage.geometry = g; drawCage(live); }
      }
    });
    tc.addEventListener('mouseUp', () => {
      const p = P.current, it = p.design.items[p.sel];
      if (!it || !t.start) return;
      if (p.mode === 'edit') { const live = liveMesh(); if (live) p.onMesh(live); }
      else {
        const pr = t.proxies[p.sel] as THREE.Mesh;
        const e = new THREE.Euler().setFromQuaternion(pr.quaternion);
        const patch: Partial<ShapeItem> = { pos: [pr.position.x, pr.position.y, pr.position.z].map((v) => Math.round(v * 10) / 10) as any, rot: [e.x, e.y, e.z].map((v) => Math.round((v * 180) / Math.PI * 10) / 10) as any };
        if (Math.abs(pr.scale.x - 1) + Math.abs(pr.scale.y - 1) + Math.abs(pr.scale.z - 1) > 1e-4) {
          if (it.mesh) patch.mesh = transformVerts(it.mesh, [...Array(vcount(it.mesh)).keys()], new THREE.Matrix4().makeScale(pr.scale.x, pr.scale.y, pr.scale.z));
          else patch.size = it.size.map((v, k) => Math.max(1, Math.round(v * [pr.scale.x, pr.scale.y, pr.scale.z][k] * 10) / 10)) as any;
        }
        p.onItem(patch);
      }
      t.start = null;
    });
    /** The edited mesh while the gizmo moves: the selection transformed by the pivot's motion (in item space). */
    function liveMesh() {
      const p = P.current, it = p.design.items[p.sel];
      if (!t.start?.mesh || !it) return null;
      const M = itemMatrix(t.start.item), Mi = M.clone().invert();
      const d = pivot.matrixWorld.clone().multiply(t.start.matrix.clone().invert());
      const local = Mi.multiply(d).multiply(M);
      return transformVerts(t.start.mesh, selVerts(t.start.mesh, p.selMode, p.picked), local);
    }
    function drawCage(m: PolyMesh) {
      t.content.children.filter((ch: any) => ch.userData.cageLines).forEach((ch: any) => { t.content.remove(ch); ch.geometry.dispose(); });
      const p = P.current, it = p.design.items[p.sel];
      const M = itemMatrix(it);
      const picked = new Set(p.picked);
      const sv = new Set(selVerts(m, p.selMode, p.picked));
      // Edges.
      const E = edges(m), pos: number[] = [], col: number[] = [];
      E.forEach(([a, b], ei) => { const on = p.selMode === 'edge' ? picked.has(ei) : p.selMode === 'vert' ? sv.has(a) && sv.has(b) : false; pos.push(...vert(m, a), ...vert(m, b)); const c2 = on ? [1, 0.6, 0.1] : [0.05, 0.05, 0.07]; col.push(...c2, ...c2); });
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: true }));
      lines.applyMatrix4(M); lines.userData.cageLines = true; lines.renderOrder = 3;
      t.content.add(lines);
      // Vertices.
      if (p.selMode === 'vert') {
        const vp: number[] = [], vc: number[] = [];
        for (let i = 0; i < vcount(m); i++) { vp.push(...vert(m, i)); const c2 = sv.has(i) ? [1, 0.6, 0.1] : [0.08, 0.08, 0.1]; vc.push(...c2); }
        const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(vc, 3));
        const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, vertexColors: true, depthTest: false }));
        pts.applyMatrix4(M); pts.userData.cageLines = true; pts.renderOrder = 4;
        t.content.add(pts);
      }
      // Selected faces tinted.
      if (p.selMode === 'face' && p.picked.length) {
        const fm: PolyMesh = { v: m.v, f: p.picked.map((i) => m.f[i]).filter(Boolean) };
        const fg = toGeometry(fm);
        const fmesh = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xff9a1a, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
        fmesh.applyMatrix4(M); fmesh.userData.cageLines = true;
        t.content.add(fmesh);
      }
    }
    t.drawCage = drawCage;
    const size = () => { const w = el.clientWidth || 280, h = el.clientHeight || 220; r.setSize(w, h, false); r.domElement.style.width = '100%'; r.domElement.style.height = '100%'; c.aspect = w / h; c.updateProjectionMatrix(); };
    const ro = new ResizeObserver(size); ro.observe(el); size();
    const loop = () => { t.raf = requestAnimationFrame(loop); o.update(); r.render(s, c); };
    loop();
    // Click picking (no drag).
    let down: { x: number; y: number } | null = null;
    r.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    r.domElement.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || tc.dragging || (tc as any).axis) { down = null; return; }
      down = null;
      pick(e);
    });
    function pick(e: PointerEvent) {
      const p = P.current, rect = r.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, c);
      if (p.mode === 'object') {
        const hit = ray.intersectObjects(t.proxies, false)[0];
        if (hit) p.onPickItem(t.proxies.indexOf(hit.object));
        return;
      }
      const it = p.design.items[p.sel];
      if (!it?.mesh || !t.cage) return;
      const m = it.mesh, M = itemMatrix(it);
      const toScreen = (q: number[]) => { const v = new THREE.Vector3(q[0], q[1], q[2]).applyMatrix4(M).project(c); return [(v.x + 1) / 2 * rect.width, (1 - v.y) / 2 * rect.height, v.z]; };
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      if (p.selMode === 'vert') {
        let best = -1, bd = 14;
        for (let i = 0; i < vcount(m); i++) { const [sx, sy, sz] = toScreen(vert(m, i)); if (sz > 1) continue; const d = Math.hypot(sx - mx, sy - my); if (d < bd) { bd = d; best = i; } }
        p.onPick(best >= 0 ? [best] : [], e.shiftKey);
      } else if (p.selMode === 'edge') {
        let best = -1, bd = 10;
        edges(m).forEach(([a, b], ei) => {
          const A = toScreen(vert(m, a)), B = toScreen(vert(m, b));
          const dx = B[0] - A[0], dy = B[1] - A[1], l = dx * dx + dy * dy, tt = l ? Math.max(0, Math.min(1, ((mx - A[0]) * dx + (my - A[1]) * dy) / l)) : 0;
          const d = Math.hypot(mx - A[0] - tt * dx, my - A[1] - tt * dy);
          if (d < bd) { bd = d; best = ei; }
        });
        p.onPick(best >= 0 ? [best] : [], e.shiftKey);
      } else {
        const hit = ray.intersectObject(t.cage, false)[0];
        const faceOf = (t.cage.geometry as any).userData?.faceOf as number[] | undefined;
        p.onPick(hit && faceOf && hit.faceIndex !== undefined ? [faceOf[hit.faceIndex as number]] : [], e.shiftKey);
      }
    }
    return () => { cancelAnimationFrame(t.raf); ro.disconnect(); o.dispose(); tc.dispose(); r.dispose(); el.innerHTML = ''; T.current = null; };
  }, []);

  // ---------------------------------------------------------------- scene content for the current state
  useEffect(() => {
    const t = T.current;
    if (!t) return;
    const { design, sel, mode, selMode, picked, gizmo, snap } = props;
    for (const ch of [...t.content.children]) { t.content.remove(ch); ch.traverse?.((q: any) => q.geometry?.dispose?.()); }
    t.proxies = [];
    t.cage = null;
    t.tc.detach();
    const it = design.items[sel];
    if (mode === 'object' || !it) {
      const g = buildDesign(design);
      t.content.add(g);
      // Invisible pick / gizmo stand-ins, one per shape (cut / intersect shapes too).
      design.items.forEach((q, i) => {
        const pm = new THREE.Mesh(geometry(q), new THREE.MeshBasicMaterial({ visible: true, transparent: true, opacity: 0, depthWrite: false }));
        pm.position.set(...q.pos); pm.rotation.set(R(q.rot[0]), R(q.rot[1]), R(q.rot[2]));
        t.content.add(pm);
        t.proxies.push(pm);
        if (i === sel) {
          const edgesG = new THREE.EdgesGeometry(pm.geometry, 25);
          const ln = new THREE.LineSegments(edgesG, new THREE.LineBasicMaterial({ color: (q.op || (q.hole ? 'cut' : 'add')) === 'add' ? 0x2bb3a3 : 0xff6b6b }));
          pm.add(ln);
        }
      });
      if (it) { t.tc.attach(t.proxies[sel]); t.tc.setMode(gizmo); }
    } else {
      // Edit mode: the cage (base mesh) and the result with its modifiers, faint.
      const m = it.mesh!;
      const M = itemMatrix(it);
      if (it.mods) {
        const res = new THREE.Mesh(toGeometry(itemMesh(it), !!it.mods.smooth || !!it.mods.subdiv), new THREE.MeshStandardMaterial({ color: it.color, transparent: true, opacity: 0.35, roughness: 0.6 }));
        res.applyMatrix4(M); t.content.add(res);
      }
      const cage = new THREE.Mesh(toGeometry(m), new THREE.MeshStandardMaterial({ color: it.color, roughness: 0.55, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 1, flatShading: true }));
      cage.applyMatrix4(M);
      t.content.add(cage);
      t.cage = cage;
      t.drawCage(m);
      // Gizmo at the centre of the selection.
      const ids = selVerts(m, selMode, picked);
      if (ids.length) {
        const c = ids.reduce((s, i) => s.add(new THREE.Vector3(...vert(m, i))), new THREE.Vector3()).multiplyScalar(1 / ids.length).applyMatrix4(M);
        t.pivot.position.copy(c); t.pivot.rotation.set(0, 0, 0); t.pivot.scale.set(1, 1, 1); t.pivot.updateMatrixWorld();
        t.tc.attach(t.pivot); t.tc.setMode(gizmo);
      }
    }
    t.tc.setTranslationSnap(snap ? 1 : null); t.tc.setRotationSnap(snap ? R(15) : null); t.tc.setScaleSnap(snap ? 0.1 : null);
  }, [props.design, props.sel, props.mode, props.selMode, props.picked, props.gizmo, props.snap]);   // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="sd-preview" ref={host} />;
}
