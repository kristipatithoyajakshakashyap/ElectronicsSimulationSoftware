// Generated avatars: a seed and a palette index give the same SVG everywhere (no image files). Each avatar
// is a coloured tile with a few soft geometric shapes and the user's initials.

export const PALETTES = [
  ['#13958f', '#7fd3cc', '#0b5f5b'],
  ['#3d5a99', '#9fb4e3', '#1f2a44'],
  ['#d0453f', '#f2a99f', '#7e221e'],
  ['#c98510', '#f3cf87', '#6e4706'],
  ['#2c9d5a', '#a3e0b9', '#155a32'],
  ['#7b4fb5', '#c9b2ec', '#422771'],
  ['#d16a2c', '#f6bf97', '#7a3712'],
  ['#2f7fb8', '#a6d0ef', '#164a70'],
];

/** Deterministic pseudo-random numbers from a string seed (mulberry32 over a string hash). */
function rng(seed) {
  let h = 1779033703;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 3432918353) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const initials = (name = '') => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

export function randomAvatar() {
  const a = new Uint8Array(7);
  crypto.getRandomValues(a);
  return { seed: [...a.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join(''), palette: a[6] % PALETTES.length };
}

export function avatarSvg(avatar = {}, name = '') {
  const [bg, soft, deep] = PALETTES[(avatar.palette ?? 0) % PALETTES.length];
  const r = rng(avatar.seed || name || 'openbench');
  const shapes = [];
  for (let i = 0; i < 3; i++) {
    const x = Math.round(r() * 100), y = Math.round(r() * 100), s = 22 + Math.round(r() * 38);
    const fill = i % 2 ? soft : deep;
    const op = (0.35 + r() * 0.35).toFixed(2);
    const kind = Math.floor(r() * 3);
    if (kind === 0) shapes.push(`<circle cx="${x}" cy="${y}" r="${s / 2}" fill="${fill}" opacity="${op}"/>`);
    else if (kind === 1) shapes.push(`<rect x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" rx="${s / 5}" fill="${fill}" opacity="${op}" transform="rotate(${Math.round(r() * 90)} ${x} ${y})"/>`);
    else shapes.push(`<path d="M${x} ${y - s / 2}L${x + s / 2} ${y + s / 2}H${x - s / 2}Z" fill="${fill}" opacity="${op}"/>`);
  }
  const text = initials(name).replace(/[<>&"]/g, '');
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${text}"><rect width="100" height="100" fill="${bg}"/>${shapes.join('')}<text x="50" y="50" dy="0.35em" text-anchor="middle" font-family="Bahnschrift, Segoe UI, sans-serif" font-weight="700" font-size="38" fill="#fff">${text}</text></svg>`;
}
