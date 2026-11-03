// Docs shown in the side panel. Guides are always listed; docs of prebuilt robots are made from the exact
// configuration of each prebuilt robot on the bench and are listed first (only while it is on the bench).
import type { Project } from '../types.ts';

export interface Doc {
  id: string;
  title: string;
  /** One line under the title in the list. */
  summary: string;
  icon: string;
  group: 'On your bench' | 'Examples' | 'Build guides' | 'Learn';
  /** Markdown-lite body (see md.tsx). */
  body: () => string;
  /** An interactive doc (e.g. the Build guide selector) instead of a Markdown body. */
  render?: () => any;
}

const guides: Doc[] = [];
type BenchDocs = (state: Project, world: any) => Doc[];
const bench: BenchDocs[] = [];

export const registerGuide = (d: Doc, first = false) => { if (!guides.some((g) => g.id === d.id)) { if (first) guides.unshift(d); else guides.push(d); } };
export const registerBenchDocs = (f: BenchDocs) => { bench.push(f); };

/** Docs of prebuilt robots on the bench first, then the guides. */
export function docsFor(state: Project, world: any): Doc[] {
  const top: Doc[] = [];
  for (const f of bench) { try { top.push(...f(state, world)); } catch (e) { console.warn('bench docs failed', e); } }
  return [...top, ...guides];
}
