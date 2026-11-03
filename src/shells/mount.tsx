// Mounts the chosen workspace into #shell. Switching unmounts one layout and mounts the other; the widgets
// (3D viewport, editor, inspector …) are moved between them, so the circuit, the running simulation and
// undo history are untouched.
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Studio } from './studio/Studio.tsx';
import { CodeWorkbench } from './code/CodeWorkbench.tsx';
import baseCss from './base.css';
import studioCss from './studio/studio.css';
import codeCss from './code/code.css';
import playCss from '../play/play.css';
import type { AnyApp } from './common.tsx';

let root: Root | null = null;

export function mountWorkspace(app: AnyApp) {
  if (!root) {
    const style = document.createElement('style');
    style.id = 'workspace-css';
    style.textContent = `${baseCss}\n${studioCss}\n${codeCss}\n${playCss}`;
    document.head.append(style);
    root = createRoot(document.getElementById('shell')!);
  }
  document.documentElement.dataset.ws = app.workspace;
  // Synchronous: the widgets are in their slots before main.js measures the viewport and fits the camera.
  flushSync(() => root!.render(app.workspace === 'code' ? <CodeWorkbench key="code" app={app} /> : <Studio key="studio" app={app} />));
}
