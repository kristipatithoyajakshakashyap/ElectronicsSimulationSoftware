// Shape designer (side panel › Shapes): build an object from basic shapes and edit them like in Blender —
// Object mode (move / rotate / scale shapes with the gizmo, booleans: add, cut, intersect; modifiers: mirror,
// array, subdivision surface, smooth) and Edit mode (vertices, edges, faces: move / rotate / scale, extrude,
// inset, subdivide, merge, fill, delete, flip). Undo / redo, keyboard shortcuts as in Blender. Save objects to
// your inventory and place them on the bench; they also appear in the Play area.
import { useCallback, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { PRIMS, buildDesign, itemMesh, itemOf, loadInventory, opOf, saveInventory, type Design, type Prim, type ShapeItem, type Mods } from './shapes.ts';
import { MeshView, itemMatrix, type Gizmo, type Mode, type SelMode } from './MeshView.tsx';
import { bounds, deleteFaces, deleteVerts, edges, extrude, fill, flip, fromGeometry, inset, mergeAt, selVerts, subdivide, vcount, type PolyMesh } from './mesh.ts';
import { geometry } from './shapes.ts';
import type { AnyApp } from '../shells/common.tsx';

const COLORS = ['#e17055', '#0984e3', '#00b894', '#fdcb6e', '#6c5ce7', '#2d3436', '#dfe6e9', '#d63031'];
const blank = (): Design => ({ id: `obj${Date.now().toString(36)}`, name: 'My object', items: [itemOf('cube')], mass: 50, dynamic: true });

function Num({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="sd-num"><span>{label}</span>
      <input type="number" step={step} value={Math.round(value * 100) / 100} onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v); }} onKeyDown={(e) => e.stopPropagation()} />
    </label>
  );
}
function Vec({ label, v, onChange, step }: { label: string; v: [number, number, number]; onChange: (v: [number, number, number]) => void; step?: number }) {
  return (
    <div className="sd-vec"><div className="sd-vec-label">{label}</div>
      {(['X', 'Y', 'Z'] as const).map((k, i) => <Num key={k} label={k} step={step} value={v[i]} onChange={(x) => { const n = [...v] as [number, number, number]; n[i] = x; onChange(n); }} />)}
    </div>
  );
}

export function ShapeDesigner({ app }: { app: AnyApp }) {
  const [big, setBig] = useState(false);
  const [design, setDesignRaw] = useState<Design>(blank);
  const [sel, setSel] = useState(0);
  const [mode, setMode] = useState<Mode>('object');
  const [selMode, setSelMode] = useState<SelMode>('face');
  const [picked, setPicked] = useState<number[]>([]);
  const [gizmo, setGizmo] = useState<Gizmo>('translate');
  const [snap, setSnap] = useState(false);
  const [extrudeBy, setExtrudeBy] = useState(10);
  const [insetBy, setInsetBy] = useState(0.25);
  const [inv, setInv] = useState<Design[]>(loadInventory);
  const [saved, setSaved] = useState('');
  const [addTo, setAddTo] = useState<'design' | 'bench'>('design');
  const past = useRef<Design[]>([]), future = useRef<Design[]>([]);
  const it = design.items[sel];
  /** Every change goes through here: it can be undone. */
  const commit = useCallback((next: Design | ((d: Design) => Design)) => {
    setDesignRaw((cur) => { const n = typeof next === 'function' ? next(cur) : next; past.current.push(cur); if (past.current.length > 80) past.current.shift(); future.current = []; return n; });
  }, []);
  const undo = () => { const p = past.current.pop(); if (!p) return; future.current.push(design); setDesignRaw(p); setPicked([]); };
  const redo = () => { const n = future.current.pop(); if (!n) return; past.current.push(design); setDesignRaw(n); setPicked([]); };
  const set = (d: Partial<Design>) => commit((x) => ({ ...x, ...d }));
  const setItem = (patch: Partial<ShapeItem>, i = sel) => commit((x) => ({ ...x, items: x.items.map((q, k) => (k === i ? { ...q, ...patch } : q)) }));
  const setMods = (patch: Partial<Mods>) => setItem({ mods: { ...(it?.mods || {}), ...patch } });
  /** Edit mode needs a mesh: the primitive becomes an editable mesh (as Blender's primitives are). */
  const toMesh = (i = sel) => { const q = design.items[i]; if (!q || q.mesh) return; setItem({ mesh: fromGeometry(geometry({ ...q, mods: undefined })) }, i); };
  const enterEdit = () => { if (!it) return; toMesh(); setMode('edit'); setPicked([]); };
  const meshOp = (fn: (m: PolyMesh) => { mesh: PolyMesh; picked?: number[] } | PolyMesh) => {
    if (!it?.mesh) return;
    const r = fn(it.mesh);
    const m = 'mesh' in r ? r.mesh : r;
    setItem({ mesh: m, size: sizeOf(m) });
    if ('mesh' in r && r.picked) setPicked(r.picked); else setPicked([]);
  };
  const sizeOf = (m: PolyMesh) => { const b = bounds(m); return [b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]].map((v) => Math.max(1, Math.round(v * 10) / 10)) as [number, number, number]; };
  const faces = () => (selMode === 'face' ? picked : []);
  const verts = () => (it?.mesh ? selVerts(it.mesh, selMode, picked) : []);
  const ops = {
    extrude: () => { if (selMode !== 'face' || !picked.length) { app.toast('Select faces to extrude (face mode, 3).', 'warn'); return; } meshOp((m) => { const r = extrude(m, faces(), extrudeBy); return { mesh: r.mesh, picked: r.faces }; }); },
    inset: () => { if (selMode !== 'face' || !picked.length) { app.toast('Select faces to inset (face mode, 3).', 'warn'); return; } meshOp((m) => { const r = inset(m, faces(), insetBy); return { mesh: r.mesh, picked: r.faces }; }); },
    subdivide: () => meshOp((m) => subdivide(m, selMode === 'face' && picked.length ? picked : undefined)),
    merge: () => { if (verts().length < 2) { app.toast('Select two or more vertices to merge.', 'warn'); return; } meshOp((m) => mergeAt(m, verts())); },
    fill: () => { if (verts().length < 3) { app.toast('Select three or more vertices (around a hole) to fill.', 'warn'); return; } meshOp((m) => fill(m, verts())); },
    delete: () => { if (!picked.length) return; meshOp((m) => (selMode === 'face' ? deleteFaces(m, picked) : deleteVerts(m, verts()))); },
    flip: () => meshOp((m) => flip(m, selMode === 'face' && picked.length ? picked : m.f.map((_, i) => i))),
    all: () => { if (!it?.mesh) return; const m = it.mesh; setPicked(selMode === 'vert' ? [...Array(vcount(m)).keys()] : selMode === 'edge' ? edges(m).map((_, i) => i) : m.f.map((_, i) => i)); },
  };
  const add = (p: Prim) => {
    commit((x) => {
      const top = x.items.reduce((m, q) => Math.max(m, q.pos[1] + q.size[1] / 2), 0);
      const n = itemOf(p, COLORS[x.items.length % COLORS.length]);
      if (x.items.length) n.pos = [0, top + n.size[1] / 2, 0];
      return { ...x, items: [...x.items, n] };
    });
    setSel(design.items.length); setMode('object');
  };
  const duplicate = () => { if (!it) return; commit((x) => ({ ...x, items: [...x.items, { ...structuredClone(it), pos: [it.pos[0] + 15, it.pos[1], it.pos[2] + 15] }] })); setSel(design.items.length); };
  /** Join every solid into one mesh (their vertices in one shape, as Ctrl+J). */
  const join = () => {
    const solids = design.items.filter((q) => opOf(q) === 'add');
    if (solids.length < 2) { app.toast('Join needs two or more solid shapes.', 'warn'); return; }
    const out: PolyMesh = { v: [], f: [] };
    for (const q of solids) {
      const m = itemMesh(q), M = itemMatrix(q), base = out.v.length / 3, p = new THREE.Vector3();
      for (let i = 0; i < vcount(m); i++) { p.set(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]).applyMatrix4(M); out.v.push(p.x, p.y, p.z); }
      for (const f of m.f) out.f.push(f.map((i) => i + base));
    }
    const joined: ShapeItem = { prim: 'cube', size: sizeOf(out), pos: [0, 0, 0], rot: [0, 0, 0], color: solids[0].color, mesh: out };
    commit((x) => ({ ...x, items: [joined, ...x.items.filter((q) => opOf(q) !== 'add')] }));
    setSel(0); setMode('object');
  };
  const remove = (i: number) => { commit((x) => ({ ...x, items: x.items.filter((_, k) => k !== i) })); setSel((s) => Math.max(0, Math.min(s, design.items.length - 2))); setMode('object'); };
  const place = (type: string, props?: Record<string, unknown>) => {
    if (app.sim.running) { app.toast('Stop the simulation to add parts.', 'warn'); return; }
    app.reveal('bench');
    app.controller.startPlace(type, props ? { props } : {});
  };
  const save = () => {
    if (!design.items.length) return;
    const list = [...inv.filter((d) => d.id !== design.id), structuredClone(design)];
    setInv(list); saveInventory(list);
    setSaved(`Saved “${design.name}” to your inventory.`);
    setTimeout(() => setSaved(''), 2500);
  };
  const removeInv = (id: string) => { const list = inv.filter((d) => d.id !== id); setInv(list); saveInventory(list); };
  const size = useMemo(() => {
    const box = new THREE.Box3().setFromObject(buildDesign(design)), s = box.getSize(new THREE.Vector3());
    return box.isEmpty() ? '—' : `${Math.round(s.x)} × ${Math.round(s.y)} × ${Math.round(s.z)} mm`;
  }, [design]);
  // Blender's keys (while the pointer / focus is in the designer).
  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'SELECT') return;
    let used = true;
    if (mod && k === 'z') { if (e.shiftKey) redo(); else undo(); }
    else if (mod && k === 'y') redo();
    else if (mod && k === 'j') join();
    else if (k === 'tab') { if (mode === 'edit') setMode('object'); else enterEdit(); }
    else if (k === 'g') setGizmo('translate');
    else if (k === 'r') setGizmo('rotate');
    else if (k === 's' && !mod) setGizmo('scale');
    else if (e.shiftKey && k === 'd') duplicate();
    else if (mode === 'edit' && k === '1') { setSelMode('vert'); setPicked([]); }
    else if (mode === 'edit' && k === '2') { setSelMode('edge'); setPicked([]); }
    else if (mode === 'edit' && k === '3') { setSelMode('face'); setPicked([]); }
    else if (mode === 'edit' && k === 'e') ops.extrude();
    else if (mode === 'edit' && k === 'i') ops.inset();
    else if (mode === 'edit' && k === 'm') ops.merge();
    else if (mode === 'edit' && k === 'f') ops.fill();
    else if (mode === 'edit' && k === 'a') ops.all();
    else if (mode === 'edit' && (k === 'x' || k === 'delete')) ops.delete();
    else if (mode === 'object' && (k === 'x' || k === 'delete') && it) remove(sel);
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  };
  const mods = it?.mods || {};
  return (
    <div className={`sd${big ? ' big' : ''}`} tabIndex={0} onKeyDown={onKey} onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('input,select,textarea')) (e.currentTarget as HTMLElement).focus(); }}>
      {big && <div className="sd-big-head"><b>Shape designer</b><span>{design.name}</span><button className="sd-btn" onClick={() => setBig(false)}>Close full screen</button></div>}
      <div className="sd-section sd-view">
        <div className="sd-row">
          <input className="sd-name" value={design.name} onChange={(e) => setDesignRaw((x) => ({ ...x, name: e.target.value }))} onKeyDown={(e) => e.stopPropagation()} aria-label="Object name" />
          <button className="sd-btn" onClick={() => { commit(blank()); setSel(0); setMode('object'); }} title="Start a new object">New</button>
          <button className="sd-btn" onClick={undo} disabled={!past.current.length} title="Undo (Ctrl+Z)">↶ Undo</button><button className="sd-btn" onClick={redo} disabled={!future.current.length} title="Redo (Ctrl+Y)">↷ Redo</button>
          {!big && <button className="sd-btn" onClick={() => setBig(true)} title="Edit in a large window">⤢ Full screen</button>}
        </div>
        <div className="sd-row sd-tools">
          <div className="sd-seg"><button className={mode === 'object' ? 'on' : ''} data-sd="object" onClick={() => setMode('object')} title="Object mode (Tab)">Object</button><button className={mode === 'edit' ? 'on' : ''} data-sd="edit" onClick={enterEdit} title="Edit mode: vertices, edges, faces (Tab)">Edit</button></div>
          {mode === 'edit' && <div className="sd-seg">{([['vert', 'Vertex', '1'], ['edge', 'Edge', '2'], ['face', 'Face', '3']] as const).map(([k, l, key]) => <button key={k} data-sd={k} className={selMode === k ? 'on' : ''} title={`${l} select (${key})`} onClick={() => { setSelMode(k); setPicked([]); }}>{l}</button>)}</div>}
          <div className="sd-seg">{([['translate', 'Move', 'G'], ['rotate', 'Rotate', 'R'], ['scale', 'Scale', 'S']] as const).map(([k, l, key]) => <button key={k} className={gizmo === k ? 'on' : ''} title={`${l} (${key})`} onClick={() => setGizmo(k)}>{l}</button>)}</div>
          <label className="sd-check"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap</label>
        </div>
        <MeshView design={design} sel={sel} mode={mode} selMode={selMode} picked={picked} gizmo={gizmo} snap={snap}
          onPickItem={(i) => { setSel(i); setPicked([]); }}
          onPick={(ids, addSel) => setPicked((p) => (addSel ? (ids.length && p.includes(ids[0]) ? p.filter((x) => x !== ids[0]) : [...new Set([...p, ...ids])]) : ids))}
          onItem={(patch) => setItem(patch)}
          onMesh={(m) => setItem({ mesh: m, size: sizeOf(m) })} />
        <div className="sd-hint">{size} · {mode === 'edit' ? `${picked.length} selected · click / Shift+click to select · E extrude · I inset · M merge · F fill · X delete · A all` : 'click a shape to select · G / R / S move, rotate, scale · Tab edit mode · Shift+D duplicate · Ctrl+J join'}</div>
      </div>

      <div className="sd-side">
      {mode === 'edit' && it?.mesh && (
        <div className="sd-section">
          <div className="sd-head">Mesh tools — {vcount(it.mesh)} vertices · {it.mesh.f.length} faces</div>
          <div className="sd-row">
            <button className="sd-btn" data-op="extrude" onClick={ops.extrude} title="Extrude the selected faces (E)">Extrude</button>
            <Num label="by (mm)" value={extrudeBy} onChange={setExtrudeBy} />
          </div>
          <div className="sd-row">
            <button className="sd-btn" data-op="inset" onClick={ops.inset} title="Inset the selected faces (I)">Inset</button>
            <Num label="amount" step={0.05} value={insetBy} onChange={(v) => setInsetBy(Math.max(0.02, Math.min(0.95, v)))} />
          </div>
          <div className="sd-prims">
            <button className="sd-chip" data-op="subdivide" onClick={ops.subdivide} title="Split the selected faces (all when none)">Subdivide</button>
            <button className="sd-chip" data-op="merge" onClick={ops.merge} title="Merge the selected vertices at their centre (M)">Merge</button>
            <button className="sd-chip" data-op="fill" onClick={ops.fill} title="New face through the selected vertices (F)">Fill</button>
            <button className="sd-chip" data-op="flip" onClick={ops.flip} title="Flip the normals of the selected faces">Flip normals</button>
            <button className="sd-chip" data-op="delete" onClick={ops.delete} title="Delete the selection (X)">Delete</button>
            <button className="sd-chip" onClick={ops.all} title="Select all (A)">Select all</button>
            <button className="sd-chip" onClick={() => setPicked([])}>Deselect</button>
          </div>
        </div>
      )}

      <div className="sd-section">
        <div className="sd-head">Add a shape</div>
        <div className="sd-row">
          <span className="sd-vec-label">Add to</span>
          <div className="sd-seg"><button className={addTo === 'design' ? 'on' : ''} onClick={() => setAddTo('design')} title="Add the shape to this object">This object</button><button className={addTo === 'bench' ? 'on' : ''} onClick={() => setAddTo('bench')} title="Place the shape on its own on the bench">Bench</button></div>
        </div>
        <div className="sd-prims">
          {PRIMS.map((p) => <button key={p.id} className="sd-chip" title={addTo === 'bench' ? `Place a ${p.label.toLowerCase()} on the bench` : `Add a ${p.label.toLowerCase()} to this object`} onClick={() => (addTo === 'bench' ? place(`shape-${p.id}`) : add(p.id))}>{p.label}</button>)}
        </div>
        <div className="sd-items">
          {design.items.map((q, i) => (
            <div key={i} className={`sd-item${i === sel ? ' on' : ''}`} onClick={() => { setSel(i); setPicked([]); if (mode === 'edit' && !q.mesh) setMode('object'); }}>
              <span className="sd-dot" style={{ background: q.color }} />
              <span className="sd-item-name">{q.mesh ? 'Mesh' : PRIMS.find((p) => p.id === q.prim)?.label}{opOf(q) === 'cut' ? ' (cut)' : opOf(q) === 'intersect' ? ' (intersect)' : ''}</span>
              <span className="sd-item-size">{q.size.map(Math.round).join('×')}</span>
              <button className="sd-x" title="Remove" onClick={(e) => { e.stopPropagation(); remove(i); }}>×</button>
            </div>
          ))}
        </div>
        <div className="sd-row"><button className="sd-btn" onClick={duplicate} title="Shift+D">Duplicate</button><button className="sd-btn" onClick={join} title="Join every solid into one mesh (Ctrl+J)">Join solids</button></div>
      </div>

      {it && (
        <div className="sd-section">
          <div className="sd-head">{it.mesh ? 'Mesh' : PRIMS.find((p) => p.id === it.prim)?.label} — shape {sel + 1}</div>
          <div className="sd-seg">
            {([['add', 'Add (union)'], ['cut', 'Cut (difference)'], ['intersect', 'Intersect']] as const).map(([k, l]) => <button key={k} className={opOf(it) === k ? 'on' : ''} onClick={() => setItem({ op: k, hole: k === 'cut' })}>{l}</button>)}
          </div>
          {!it.mesh && <Vec label="Size (mm)" v={it.size} onChange={(v) => setItem({ size: v.map((x) => Math.max(1, x)) as [number, number, number] })} />}
          <Vec label="Position (mm, Y = up)" v={it.pos} onChange={(v) => setItem({ pos: v })} />
          <Vec label="Rotation (°)" v={it.rot} step={5} onChange={(v) => setItem({ rot: v })} />
          <div className="sd-head">Modifiers</div>
          <div className="sd-row">
            <span className="sd-vec-label">Mirror</span>
            {(['X', 'Y', 'Z'] as const).map((a, k) => <label key={a} className="sd-check"><input type="checkbox" checked={!!mods.mirror?.[k]} onChange={(e) => { const m = [...(mods.mirror || [false, false, false])] as [boolean, boolean, boolean]; m[k] = e.target.checked; setMods({ mirror: m }); }} /> {a}</label>)}
          </div>
          <div className="sd-row">
            <span className="sd-vec-label">Array</span>
            <Num label="count" value={mods.array?.count ?? 1} onChange={(v) => setMods({ array: { count: Math.max(1, Math.min(50, Math.round(v))), off: mods.array?.off || [30, 0, 0] } })} />
          </div>
          {(mods.array?.count ?? 1) > 1 && <Vec label="Array offset (mm)" v={mods.array!.off} onChange={(v) => setMods({ array: { count: mods.array!.count, off: v } })} />}
          <div className="sd-row">
            <span className="sd-vec-label">Subdivision surface</span>
            <div className="sd-seg">{[0, 1, 2, 3].map((n) => <button key={n} className={(mods.subdiv || 0) === n ? 'on' : ''} onClick={() => setMods({ subdiv: n })}>{n}</button>)}</div>
            <label className="sd-check"><input type="checkbox" checked={!!mods.smooth} onChange={(e) => setMods({ smooth: e.target.checked })} /> Smooth shading</label>
          </div>
          <div className="sd-colors">
            {COLORS.map((c) => <button key={c} className={`sd-swatch${it.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setItem({ color: c })} aria-label={c} />)}
            <input type="color" value={it.color} onChange={(e) => setItem({ color: e.target.value })} aria-label="Custom colour" />
          </div>
          {!it.mesh && <div className="sd-row"><button className="sd-btn" onClick={() => toMesh()} title="Make the primitive an editable mesh">Convert to mesh</button></div>}
        </div>
      )}

      <div className="sd-section">
        <div className="sd-head">Physics</div>
        <div className="sd-row">
          <Num label="Mass (g)" value={design.mass} onChange={(v) => set({ mass: Math.max(1, v) })} />
          <label className="sd-check"><input type="checkbox" checked={design.dynamic} onChange={(e) => set({ dynamic: e.target.checked })} /> Can be pushed / picked</label>
        </div>
        <div className="sd-row">
          <button className="sd-btn primary" onClick={save}>Save to inventory</button>
          <button className="sd-btn" onClick={() => place('custom-object', { design: structuredClone(design), dynamic: design.dynamic })}>Place on bench</button>
        </div>
        {saved && <div className="sd-saved">{saved}</div>}
      </div>

      <div className="sd-section">
        <div className="sd-head">Inventory — my objects</div>
        {!inv.length && <div className="sd-hint">Objects you save appear here, in every project.</div>}
        {inv.map((d) => (
          <div key={d.id} className="sd-inv">
            <span className="sd-inv-name">{d.name}</span>
            <span className="sd-item-size">{d.items.length} shape{d.items.length > 1 ? 's' : ''} · {d.mass} g</span>
            <button className="sd-btn" onClick={() => place('custom-object', { design: structuredClone(d), dynamic: d.dynamic })}>Place</button>
            <button className="sd-btn" onClick={() => { commit(structuredClone(d)); setSel(0); setMode('object'); }}>Edit</button>
            <button className="sd-x" title="Delete from inventory" onClick={() => removeInv(d.id)}>×</button>
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}
