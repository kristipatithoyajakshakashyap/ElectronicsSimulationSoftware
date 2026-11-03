// Parts & cost window (React): the final build's parts with prices and the total, in a few currencies, plus
// downloads of the parts list and the build kit. Data comes from buildkit.js (final build, bill of materials).
import { useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { finalBuild, billOfMaterials, bomCsv, sourceNote } from './buildkit.js';
import { CURRENCIES, money } from '../parts/prices.ts';

interface BomRow { type: string; name: string; value: string; refs: string[]; qty: number; unit: number; total: number; note: string; tool: boolean }
interface Bom { rows: BomRow[]; total: number }
interface Info { fromRun: boolean; at: number | null; dropped: string[] }
/** What the window needs from the app (main.js kitCtx()). */
export interface PartsCtx { store: { state: { name: string } }; onKit: (cur: string) => void; [k: string]: any }

const readCurrency = () => { try { return localStorage.getItem('openbench.currency') || 'USD'; } catch { return 'USD'; } };

export function PartsWindow({ ctx, onClose, inline = false }: { ctx: PartsCtx; onClose: () => void; inline?: boolean }) {
  const [cur, setCur] = useState(readCurrency);
  // The final build is computed once per opening (it builds a throwaway world and schematic).
  const { bom, info } = useMemo(() => {
    const fin = finalBuild(ctx);
    try { return { bom: billOfMaterials(fin) as Bom, info: fin.info as Info }; } finally { fin.cleanup(); }
  }, [ctx]);
  const rows = bom.rows.filter((r) => !r.tool), tools = bom.rows.filter((r) => r.tool);
  const changeCurrency = (c: string) => { setCur(c); try { localStorage.setItem('openbench.currency', c); } catch { /* storage off */ } };
  const downloadCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bomCsv(bom, cur)], { type: 'text/csv' }));
    a.download = `${(ctx.store.state.name || 'circuit').replace(/[^\w-]+/g, '-')}-parts.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className={inline ? 'pc inline' : 'modal pc'} role={inline ? undefined : 'dialog'} aria-label="Parts and cost">
      <div className="pc-head">
        <h3>Parts &amp; cost</h3><span className="sp" />
        <label className="pc-cur">Currency{' '}
          <select value={cur} onChange={(e) => changeCurrency(e.target.value)}>
            {Object.entries(CURRENCIES).map(([k, c]) => <option key={k} value={k}>{k} ({c.symbol})</option>)}
          </select>
        </label>
        {!inline && <button className="pc-x" aria-label="Close" onClick={onClose}>×</button>}
      </div>
      <p className={`pc-src${info.fromRun ? '' : ' warn'}`}>
        {sourceNote(info)}{info.dropped.length ? ` Left out (not connected): ${info.dropped.join(', ')}.` : ''}
      </p>
      <div className="pc-body">
        {rows.length ? (
          <table>
            <thead><tr><th>Part</th><th className="n">Qty</th><th className="n">Each</th><th className="n">Total</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.type}|${r.value}|${i}`}>
                  <td><b>{r.name}</b>{r.value && <span className="v">{r.value}</span>}{r.refs.length > 0 && <span className="refs">{r.refs.join(', ')}</span>}{r.note && <span className="note">{r.note}</span>}</td>
                  <td className="n">{r.qty}</td><td className="n">{money(r.unit, cur)}</td><td className="n">{money(r.total, cur)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>Total ({rows.reduce((s, r) => s + r.qty, 0)} items)</td><td /><td /><td className="n">{money(bom.total, cur)}</td></tr></tfoot>
          </table>
        ) : <p className="pc-empty">No parts on the bench yet.</p>}
        {tools.length > 0 && <p className="pc-tools">Bench tools (not in the total): {tools.map((t) => `${t.name} ≈ ${money(t.unit, cur)}`).join(' · ')}</p>}
        <p className="pc-foot">Typical single-unit retail prices (2026). Real prices vary by shop and country; packs are cheaper. Exchange rates are approximate.</p>
      </div>
      <div className="pc-actions">
        <button className="pc-csv" onClick={downloadCsv}>Download parts list (CSV)</button>
        <button className="pc-kit primary" onClick={() => ctx.onKit(cur)}>Download build kit (.zip)</button>
      </div>
    </div>
  );
}

let host: HTMLElement | null = null, root: Root | null = null;
export function openPartsWindow(ctx: PartsCtx) {
  if (!host) {
    host = document.createElement('div');
    host.id = 'parts-cost';
    host.className = 'modal-back';
    host.addEventListener('click', (e) => { if (e.target === host) close(); });
    document.body.append(host);
    root = createRoot(host);
  }
  const close = () => host!.classList.remove('open');
  // A fresh key each opening: the parts are recomputed from the current final build.
  root!.render(<PartsWindow key={Date.now()} ctx={ctx} onClose={close} />);
  host.classList.add('open');
}
