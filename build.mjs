// Bundles src/ into a single self-contained dist/index.html (no network needed at runtime), the same
// builder as dist/app.html for the web server, and the web pages (home, login, sign-up, profile).
import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const TEMPLATE = 'index.template.html';
const OUT = 'dist/index.html';

// Keep "</script" inside a bundle from closing the inline tag.
const inline = (js) => `<script>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`;

async function writeHtml(js) {
  const template = await readFile(TEMPLATE, 'utf8');
  const html = template.replace('<!--APP_SCRIPT-->', () => inline(js));
  await mkdir('dist', { recursive: true });
  await writeFile(OUT, html);
  await writeFile('dist/app.html', html);
  console.log(`[build] ${OUT} + dist/app.html ${(html.length / 1024).toFixed(0)} KB`);
}

const options = {
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: !watch,
  write: false,
  legalComments: 'none',
  jsx: 'automatic',
  // Workspace styles are imported as text and injected when the workspace mounts.
  loader: { '.css': 'text' },
  // React is bundled in production mode (no dev warnings, smaller).
  define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') },
  plugins: [{
    name: 'inline-html',
    setup(build) {
      build.onEnd(async (result) => {
        if (result.errors.length) return;
        await writeHtml(result.outputFiles[0].text);
      });
    },
  }],
};

/** Web pages: each HTML file gets the shared theme CSS and its own bundled script inlined. */
const PAGES = [
  { out: 'home.html', html: 'web/home.html', js: 'web/home.tsx' },
  { out: 'login.html', html: 'web/auth.html', js: 'web/auth.js', vars: { MODE: 'login', TITLE: 'Log in' } },
  { out: 'signup.html', html: 'web/auth.html', js: 'web/auth.js', vars: { MODE: 'signup', TITLE: 'Sign up' } },
  { out: 'profile.html', html: 'web/profile.html', js: 'web/profile.tsx' },
];

async function buildPages() {
  const css = await readFile('web/theme.css', 'utf8');
  await mkdir('dist/assets', { recursive: true });
  for (const p of PAGES) {
    const r = await esbuild.build({ entryPoints: [p.js], bundle: true, format: 'iife', target: 'es2020', minify: true, write: false, legalComments: 'none', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } });
    let html = (await readFile(p.html, 'utf8'))
      .replace('<!--STYLE-->', () => `<style>\n${css}\n</style>`)
      .replace('<!--SCRIPT-->', () => inline(r.outputFiles[0].text));
    for (const [k, v] of Object.entries(p.vars || {})) html = html.replaceAll(`<!--${k}-->`, v);
    await writeFile(`dist/${p.out}`, html);
  }
  if (existsSync('web/img')) await cp('web/img', 'dist/assets', { recursive: true });
  console.log(`[build] web pages: ${PAGES.map((p) => p.out).join(', ')}`);
}

if (watch) {
  await buildPages();
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('[build] watching src/ - refresh dist/index.html after changes');
} else {
  await esbuild.build(options);
  await buildPages();
}
