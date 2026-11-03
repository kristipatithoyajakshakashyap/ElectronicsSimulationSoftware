// A circuit drawn as the 2D breadboard diagram (illustrated top views of the parts, real wire colours), for the
// docs and the example cards. Parts and wires in `highlight` (the ones a build step adds) are outlined.
import { useEffect, useMemo, useState } from 'react';
import { World } from '../core/world.ts';
import { diagramSvg } from '../ui/breadboard2d.tsx';
import { onTopViews } from '../render/topview.js';
import type { Project } from '../types.ts';

export function CircuitDiagram({ project, highlight, pad = 8, className = 'md-diagram' }: { project: Project; highlight?: Set<string>; pad?: number; className?: string }) {
  const [ver, setVer] = useState(0);
  // Part pictures are made on demand: redraw when they are ready.
  useEffect(() => { const off = onTopViews(() => setVer((v) => v + 1)); return () => { off(); }; }, []);
  const html = useMemo(() => {
    try {
      const world = new World({ state: project });
      const r = diagramSvg(project, world as any, { images: true, selected: highlight });
      const vb = `${r.box.x - pad} ${r.box.y - pad} ${r.box.w + pad * 2} ${r.box.h + pad * 2}`;
      return `<svg xmlns="http://www.w3.org/2000/svg" class="bb-svg" viewBox="${vb}" preserveAspectRatio="xMidYMid meet">${r.body}</svg>`;
    } catch (e) {
      console.warn('diagram failed', e);
      return '';
    }
  }, [project, highlight, ver, pad]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
