// A web browser on the bench's simulated network: open a board's web server (http://esp32.local/,
// http://192.168.1.101/) or a simulated internet service. Pages render in a sandboxed frame without access to the
// app or the real network: a small script inside the frame routes links, forms and fetch() through the simulated
// network (postMessage), so a page's buttons reach the board's WebServer handlers like on a phone.
import { useEffect, useRef, useState } from 'react';
import { useApp, type App } from '../app/app.ts';

type AnyApp = App & Record<string, any>;
const HOST = 'openbench-browser';

/** Inside the frame: links, forms and fetch() go to the parent, which answers over the simulated network. */
const SHIM = (base: string) => `<script>(()=>{const B=${JSON.stringify(base)};let n=0;const W=new Map();
const abs=(u)=>{try{return new URL(u,B).href}catch(e){return u}};
addEventListener('message',(e)=>{const d=e.data||{};if(d.ob==='fetch-reply'&&W.has(d.id)){W.get(d.id)(d);W.delete(d.id);}});
document.addEventListener('click',(e)=>{const a=e.target.closest&&e.target.closest('a[href]');if(!a)return;const h=a.getAttribute('href');if(!h||h.startsWith('#')||h.startsWith('javascript:'))return;e.preventDefault();parent.postMessage({ob:'nav',url:abs(h),method:'GET'},'*');},true);
document.addEventListener('submit',(e)=>{const f=e.target;e.preventDefault();const m=(f.method||'GET').toUpperCase();const q=new URLSearchParams(new FormData(f)).toString();const u=abs(f.getAttribute('action')||'');parent.postMessage(m==='GET'?{ob:'nav',url:u.split('?')[0]+'?'+q,method:'GET'}:{ob:'nav',url:u,method:m,body:q,type:'application/x-www-form-urlencoded'},'*');},true);
window.fetch=(u,o={})=>new Promise((res,rej)=>{const id=++n;W.set(id,(d)=>{if(d.error){rej(new TypeError(d.error));return;}res({ok:d.status<400,status:d.status,text:async()=>d.body,json:async()=>JSON.parse(d.body),headers:{get:(k)=>d.headers[(k||'').toLowerCase()]??null}});});parent.postMessage({ob:'fetch',id,url:abs(String(u)),method:(o.method||'GET').toUpperCase(),body:o.body==null?'':String(o.body),headers:o.headers||{}},'*');});
const X=XMLHttpRequest;void X;})();</script>`;

export function VirtualBrowser({ app: a }: { app: App }) {
  const app = useApp(a) as AnyApp;
  const net = (app.sim as any).net;
  const frame = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState<string>(() => app.browserUrl || '');
  const [input, setInput] = useState(url || 'http://');
  const [page, setPage] = useState<{ status: number; type: string; body: string } | null>(null);
  const [msg, setMsg] = useState('Type the address of a board on the network (see IoT › Network), e.g. http://esp32.local/');
  const [hist, setHist] = useState<string[]>([]);
  const busy = useRef(false);

  const request = (method: string, u: string, body: string, headers: Record<string, string>, done: (r: any) => void) => {
    if (!app.sim.running) { done('The simulation is not running: press Run so the boards are on the network.'); return; }
    net.host(HOST, 'Web browser', 'app');
    net.http(HOST, method, u, body, headers, done, 10000);
  };
  const go = (u: string, method = 'GET', body = '', type = '', push = true) => {
    if (!u || busy.current) return;
    if (!/^[a-z]+:\/\//i.test(u)) u = `http://${u}`;
    busy.current = true;
    setInput(u);
    setMsg(`Loading ${u}…`);
    request(method, u, body, type ? { 'Content-Type': type } : {}, (r: any) => {
      busy.current = false;
      if (typeof r === 'string') { setPage(null); setMsg(r === 'connection refused' ? `${u}: connection refused (is a web server running on port 80?)` : /resolve/.test(r) ? `${u}: this name is not on the network` : `${u}: ${r}`); return; }
      setUrl(u); app.browserUrl = u;
      if (push) setHist((h) => [...h, u].slice(-50));
      setPage({ status: r.status, type: r.headers['content-type'] || 'text/plain', body: r.body });
      setMsg('');
    });
  };
  useEffect(() => { (app as any).openInBrowser = (u: string) => go(u); return () => { (app as any).openInBrowser = null; }; });
  useEffect(() => { if (app.browserPending) { const u = app.browserPending; app.browserPending = null; go(u); } });
  // Messages from the page (links, forms, fetch).
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data || {};
      if (d.ob === 'nav' && typeof d.url === 'string') go(d.url, d.method || 'GET', d.body || '', d.type || '');
      if (d.ob === 'fetch' && typeof d.url === 'string') {
        request(String(d.method || 'GET'), d.url, String(d.body || ''), d.headers && typeof d.headers === 'object' ? d.headers : {}, (r: any) => {
          frame.current?.contentWindow?.postMessage(typeof r === 'string' ? { ob: 'fetch-reply', id: d.id, error: r } : { ob: 'fetch-reply', id: d.id, status: r.status, body: r.body, headers: r.headers }, '*');
        });
      }
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  });
  const html = page && /html/i.test(page.type);
  const doc = !page ? '' : html ? `${SHIM(url)}${page.body}` : `<pre style="font:13px ui-monospace,monospace;white-space:pre-wrap;margin:12px">${page.body.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`;
  return (
    <div className="vb">
      <form className="vb-bar" onSubmit={(e) => { e.preventDefault(); go(input.trim()); }}>
        <button type="button" className="vb-btn" title="Back" disabled={hist.length < 2} onClick={() => { const h = hist.slice(0, -1); setHist(h); go(h[h.length - 1], 'GET', '', '', false); }}>←</button>
        <button type="button" className="vb-btn" title="Reload" disabled={!url} onClick={() => go(url, 'GET', '', '', false)}>⟳</button>
        <input className="vb-url" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label="Address" spellCheck={false} />
        <span className="vb-status">{page ? `${page.status}` : ''}</span>
        <button className="vb-btn go" type="submit">Go</button>
      </form>
      <div className="vb-note">Simulated network · pages from boards and simulated services only</div>
      {msg && <div className="vb-msg">{msg}</div>}
      {page && <iframe ref={frame} className="vb-frame" title="Page" sandbox="allow-scripts allow-forms" srcDoc={doc} />}
    </div>
  );
}
