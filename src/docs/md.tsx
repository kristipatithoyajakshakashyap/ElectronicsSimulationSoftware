// A small Markdown renderer for the docs: headings, paragraphs, bullet / numbered lists, code blocks (with
// the editor's highlighter), tables, notes (> **Tip** / **Warning**), bold, italics and inline code.
import type { ReactNode } from 'react';
import { highlight, highlightPy } from '../ui/code-panel.tsx';
import { WiringDiagram } from './WiringDiagram.tsx';
import { RobotCircuitSteps } from './CircuitSteps.tsx';

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\(#[^)]+\))/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (m[1]) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>);
    else if (m[2]) out.push(<b key={`${key}-${i++}`}>{inline(t.slice(2, -2), key + 1)}</b>);
    else if (m[3]) out.push(<i key={`${key}-${i++}`}>{t.slice(1, -1)}</i>);
    else if (m[4]) { const [, label, href] = /\[([^\]]+)\]\(#([^)]+)\)/.exec(t)!; out.push(<a key={`${key}-${i++}`} href={`#${href}`} data-doc={href}>{label}</a>); }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const fence = /^```(\w*)/.exec(l);
    if (fence) {
      const lang = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      const code = body.join('\n');
      if (lang === 'circuit') {
        try { blocks.push(<RobotCircuitSteps key={k++} spec={JSON.parse(code)} />); } catch { blocks.push(<pre key={k++}>Circuit: invalid spec</pre>); }
        continue;
      }
      if (lang === 'wiring') {
        try { blocks.push(<WiringDiagram key={k++} spec={JSON.parse(code)} />); } catch { blocks.push(<pre key={k++}>Wiring diagram: invalid spec</pre>); }
        continue;
      }
      const html = lang === 'python' || lang === 'py' ? highlightPy(code) : lang === 'cpp' || lang === 'c' || lang === 'ino' ? highlight(code) : code.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      blocks.push(
        <div className="md-code" key={k++}>
          <div className="md-code-bar"><span>{lang === 'python' || lang === 'py' ? 'Python' : lang === 'cpp' || lang === 'ino' ? 'C++ (Arduino)' : lang || 'text'}</span>
            <button onClick={() => navigator.clipboard?.writeText(code)} title="Copy">Copy</button></div>
          <pre dangerouslySetInnerHTML={{ __html: html }} />
        </div>,
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (h) { const T = `h${Math.min(4, h[1].length + 1)}` as 'h2'; blocks.push(<T key={k++} id={h[2].toLowerCase().replace(/[^a-z0-9]+/g, '-')}>{inline(h[2])}</T>); i++; continue; }
    if (/^>\s?/.test(l)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''));
      const kind = /^\*\*(warning|danger|safety)/i.test(body[0]) ? 'warn' : /^\*\*(tip|note)/i.test(body[0]) ? 'tip' : 'note';
      blocks.push(<div className={`md-note ${kind}`} key={k++}>{body.map((b, j) => <p key={j}>{inline(b)}</p>)}</div>);
      continue;
    }
    if (/^\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\|/.test(lines[i])) { if (!/^\|[\s:-]+\|/.test(lines[i]) || rows.length !== 1) rows.push(lines[i].replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); i++; }
      const [head, ...rest] = rows;
      blocks.push(
        <div className="md-table" key={k++}><table>
          <thead><tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rest.filter((r) => !r.every((c) => /^:?-+:?$/.test(c))).map((r, j) => <tr key={j}>{r.map((c, n) => <td key={n}>{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s/.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*([-*]|\d+\.)\s/, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s/.test(lines[i])) item += ` ${lines[i++].trim()}`;
        items.push(item);
      }
      const L = ordered ? 'ol' : 'ul';
      blocks.push(<L key={k++}>{items.map((it, j) => <li key={j}>{inline(it)}</li>)}</L>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#|```|>|\||\s*([-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={k++}>{inline(para.join(' '))}</p>);
  }
  return <div className="md">{blocks}</div>;
}
