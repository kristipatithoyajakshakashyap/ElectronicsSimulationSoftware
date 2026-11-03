// The work mat under the parts: industry-style presets (green self-healing cutting mat, ESD mats,
// engineering grid, blueprint paper …) with a fine grid on a repeating tile (sharp at any zoom) and an
// overlay for the large markings: major lines, rulers with numbers along the edges and 45° / 60° guides.
import { canvasTexture } from './textures.ts';

export const MAT_PRESETS = {
  'cutting-green': { label: 'Green cutting mat', mat: '#17533a', line: '#5f9e80', major: '#a9d6be', text: '#d6efe1', edge: '#123f2c', bg: '#1c1f23', angles: true, rulers: true },
  'esd-blue': { label: 'Blue ESD mat', mat: '#1d4673', line: '#5d86b4', major: '#a3c2e2', text: '#d8e6f5', edge: '#163757', bg: '#1c1f23', angles: false, rulers: true },
  'esd-gray': { label: 'Grey ESD mat', mat: '#7f878d', line: '#b2b9be', major: '#d3d8db', text: '#eef1f3', edge: '#697177', bg: '#1c1f23', angles: false, rulers: true },
  'engineering': { label: 'Engineering grid (light grey)', mat: '#e4e8eb', line: '#d0d6da', major: '#bcc4ca', text: '#7b858d', edge: '#f1f3f5', bg: '#1c1f23', angles: false, rulers: false },
  'blueprint-paper': { label: 'Drafting paper (cream)', mat: '#f6eedf', line: '#ecdfc6', major: '#dfcca9', text: '#b59b70', edge: '#eadcc2', bg: '#f3ead9', angles: false, rulers: true },
  'blueprint': { label: 'Blueprint (blue)', mat: '#1f4e8c', line: '#4f7bb6', major: '#8fb0dc', text: '#cfe0f5', edge: '#183f72', bg: '#152238', angles: true, rulers: true },
  'black': { label: 'Black silicone mat', mat: '#25272b', line: '#3b3f45', major: '#555a62', text: '#9aa1a9', edge: '#1b1d20', bg: '#121315', angles: false, rulers: true },
  'white': { label: 'White lab bench', mat: '#f7f8f9', line: '#e3e6e9', major: '#cfd4d8', text: '#9aa3ab', edge: '#e9ecef', bg: '#dfe3e6', angles: false, rulers: false },
  'wood': { label: 'Wooden workbench', mat: '#b98a5a', line: '#a87a4c', major: '#9a6c40', text: '#5e3f22', edge: '#8a5f36', bg: '#2a221b', angles: false, rulers: false, wood: true },
};

/** Fill in a full settings object from user prefs (preset + optional overrides). */
export function benchSettings(prefs = {}, theme = 'dark') {
  const preset = MAT_PRESETS[prefs.preset] ? prefs.preset : theme === 'light' ? 'blueprint-paper' : 'cutting-green';
  const p = MAT_PRESETS[preset];
  return {
    preset,
    mat: prefs.mat || p.mat, line: prefs.line || p.line, major: prefs.major || p.major, text: prefs.text || p.text, edge: prefs.edge || p.edge, bg: prefs.bg || p.bg,
    grid: Number(prefs.grid) || 2.54, majorEvery: Number(prefs.majorEvery) || (Number(prefs.grid) === 10 ? 5 : 10),
    showGrid: prefs.showGrid !== false, rulers: prefs.rulers ?? p.rulers, angles: prefs.angles ?? p.angles, units: prefs.units || 'mm', wood: !!p.wood && !prefs.mat,
  };
}

/** Repeating tile: background colour + the fine grid (one tile = 10 cells). */
export function tileTexture(s, matW, matD) {
  const tex = canvasTexture(1024, 1024, (ctx, w) => {
    ctx.fillStyle = s.mat; ctx.fillRect(0, 0, w, w);
    if (s.wood) {
      for (let i = 0; i < 90; i++) { ctx.strokeStyle = `rgba(80,45,15,${0.04 + Math.random() * 0.08})`; ctx.lineWidth = 1 + Math.random() * 3; ctx.beginPath(); const y = Math.random() * w; ctx.moveTo(0, y); for (let x = 0; x <= w; x += 64) ctx.lineTo(x, y + Math.sin(x / 90 + i) * 6); ctx.stroke(); }
    }
    if (!s.showGrid) return;
    const cell = w / 10;
    ctx.fillStyle = s.line;
    for (let i = 0; i < 10; i++) { const p = i * cell; ctx.fillRect(p, 0, 2, w); ctx.fillRect(0, p, w, 2); }
  }, { repeat: true });
  const tile = s.grid * 10;
  tex.repeat.set(matW / tile, matD / tile);
  return tex;
}

/** Overlay: major grid lines, angle guides and edge rulers with numbers (transparent elsewhere). */
export function overlayTexture(s, matW, matD) {
  const PX = 2.5;   // px per mm
  return canvasTexture(Math.round(matW * PX), Math.round(matD * PX), (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H);
    const mm = (v) => v * PX;
    const step = s.grid * s.majorEvery;
    if (s.showGrid) {
      ctx.strokeStyle = s.major; ctx.lineWidth = 2.2; ctx.globalAlpha = 0.85;
      for (let x = 0; x <= matW; x += step) { ctx.beginPath(); ctx.moveTo(mm(x), 0); ctx.lineTo(mm(x), H); ctx.stroke(); }
      for (let y = 0; y <= matD; y += step) { ctx.beginPath(); ctx.moveTo(0, mm(y)); ctx.lineTo(W, mm(y)); ctx.stroke(); }
    }
    if (s.angles) {
      ctx.strokeStyle = s.major; ctx.lineWidth = 2; ctx.globalAlpha = 0.5;
      ctx.setLineDash([mm(6), mm(4)]);
      for (const [x0, y0, dx, dy] of [[0, 0, 1, 1], [matW, 0, -1, 1], [0, matD, 1, -1], [matW, matD, -1, -1]]) {
        for (const ang of [45, 60]) {
          const t = Math.tan((ang * Math.PI) / 180);
          ctx.beginPath(); ctx.moveTo(mm(x0), mm(y0)); ctx.lineTo(mm(x0 + dx * matD / t), mm(y0 + dy * matD)); ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    if (s.rulers) {
      // Ruler bands along all four edges: ticks every mm / cm (or 1/10 inch) with numbers.
      const band = 14;
      ctx.fillStyle = s.text; ctx.strokeStyle = s.text;
      const inch = s.units === 'in';
      const tick = inch ? 2.54 : 1, label = inch ? 25.4 : 10;
      ctx.font = `600 ${mm(4.2)}px "JetBrains Mono", Consolas, monospace`;
      for (const [along, len] of [['x', matW], ['y', matD]]) {
        for (let v = 0, i = 0; v <= len + 0.01; v += tick, i++) {
          const big = Math.abs((v / label) - Math.round(v / label)) < 1e-6;
          const mid = !big && (inch ? i % 5 === 0 : i % 5 === 0);
          const l = big ? 6 : mid ? 4 : 2.2;
          ctx.lineWidth = big ? 2.4 : 1.4;
          for (const edge of [0, 1]) {
            ctx.beginPath();
            if (along === 'x') { const y = edge ? H : 0; ctx.moveTo(mm(v), y); ctx.lineTo(mm(v), y + (edge ? -mm(l) : mm(l))); }
            else { const x = edge ? W : 0; ctx.moveTo(x, mm(v)); ctx.lineTo(x + (edge ? -mm(l) : mm(l)), mm(v)); }
            ctx.stroke();
          }
          if (big && v > 0 && v < len - 1) {
            const n = String(Math.round(inch ? v / 25.4 : v / 10));
            ctx.textAlign = 'center';
            if (along === 'x') { ctx.fillText(n, mm(v), mm(11)); ctx.fillText(n, mm(v), H - mm(8)); }
            else { ctx.textAlign = 'left'; ctx.fillText(n, mm(8), mm(v) + mm(1.5)); ctx.textAlign = 'right'; ctx.fillText(n, W - mm(8), mm(v) + mm(1.5)); }
          }
        }
      }
      ctx.font = `700 ${mm(5)}px "JetBrains Mono", Consolas, monospace`;
      ctx.textAlign = 'left';
      ctx.globalAlpha = 0.8;
      ctx.fillText(`${MAT_PRESETS[s.preset]?.label.toUpperCase() || 'WORK MAT'}  ·  GRID ${s.grid} mm  ·  ${inch ? 'INCH' : 'CM'} SCALE`, mm(band + 6), H - mm(band + 4));
      ctx.globalAlpha = 1;
    }
  });
}
