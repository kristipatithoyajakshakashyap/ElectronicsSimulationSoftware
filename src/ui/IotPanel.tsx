// Side panel › IoT: the bench's simulated network. Dashboard (widgets bound to MQTT topics: gauge, chart,
// switch, slider, button, LED, value), MQTT explorer (topics, retained values, publish) and Network (WiFi access
// points, devices with their IP addresses, packet log). Everything talks to the built-in broker and the
// simulated network: nothing leaves the app.
import { useState } from 'react';
import { useApp, type App } from '../app/app.ts';
import { SERVICE_NAMES } from '../sim/net.ts';

type AnyApp = App & Record<string, any>;
export interface Widget { id: string; type: 'gauge' | 'chart' | 'switch' | 'slider' | 'button' | 'led' | 'value'; title: string; topic: string; min?: number; max?: number; unit?: string; on?: string; off?: string; payload?: string }
const KINDS: [Widget['type'], string][] = [['gauge', 'Gauge'], ['chart', 'Line chart'], ['value', 'Value'], ['led', 'Indicator'], ['switch', 'Switch'], ['slider', 'Slider'], ['button', 'Button']];
const SRC = 'OpenBench dashboard';
const truthyPayload = (p?: string) => !!p && /^(1|on|true|high|yes|open)$/i.test(p.trim());

function Gauge({ v, min, max, unit }: { v: number | null; min: number; max: number; unit?: string }) {
  const f = v === null ? 0 : Math.max(0, Math.min(1, (v - min) / (max - min || 1)));
  const a = Math.PI * (1 - f), r = 38, cx = 50, cy = 50;
  const x = cx + r * Math.cos(a), y = cy - r * Math.sin(a);
  return (
    <svg viewBox="0 0 100 62" className="iot-gauge">
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} className="g-track" />
      {v !== null && <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`} className="g-fill" />}
      <text x="50" y="47" className="g-val">{v === null ? '—' : +v.toFixed(2)}</text>
      <text x="50" y="59" className="g-unit">{unit || ''}</text>
      <text x="12" y="60" className="g-lim">{min}</text><text x="88" y="60" className="g-lim">{max}</text>
    </svg>
  );
}
function Chart({ pts }: { pts: [number, number][] }) {
  if (pts.length < 2) return <div className="iot-empty">Waiting for numbers on this topic…</div>;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  let lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const X = (t: number) => 4 + ((t - t0) / (t1 - t0 || 1)) * 192, Y = (v: number) => 56 - ((v - lo) / (hi - lo)) * 50;
  return (
    <svg viewBox="0 0 200 62" className="iot-chart" preserveAspectRatio="none">
      <polyline points={pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')} />
      <text x="4" y="10">{+hi.toFixed(2)}</text><text x="4" y="60">{+lo.toFixed(2)}</text>
    </svg>
  );
}

function Dashboard({ app }: { app: AnyApp }) {
  const net = (app.sim as any).net;
  const widgets: Widget[] = (app.store.state as any).iot?.widgets || [];
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<Widget>({ id: '', type: 'gauge', title: '', topic: '', min: 0, max: 100 });
  const save = (list: Widget[]) => app.store.mutate((st: any) => { st.iot = { ...(st.iot || {}), widgets: list }; }, { reason: 'meta' });
  const pub = (topic: string, payload: string) => { if (!app.sim.running) { app.toast('Run the simulation: the dashboard talks to the boards over the simulated network.', 'warn'); return; } net.publishFrom(SRC, topic, payload, true); app.changed(); };
  const last = (t: string) => net.topics.get(t)?.payload as string | undefined;
  return (
    <div className="iot-dash">
      <div className="iot-bar">
        <span className="iot-dot" data-on={app.sim.running ? '1' : '0'} />{app.sim.running ? 'Live: broker.local:1883' : 'Not running: press Run'}
        <span className="sp" />
        <button className={`iot-btn${edit ? ' on' : ''}`} onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Edit'}</button>
      </div>
      {!widgets.length && !edit && <div className="iot-empty">No widgets yet. Press Edit to add a gauge, chart, switch or button bound to an MQTT topic.</div>}
      <div className="iot-grid">
        {widgets.map((w) => {
          const p = last(w.topic), v = p !== undefined && Number.isFinite(parseFloat(p)) ? parseFloat(p) : null;
          return (
            <div key={w.id} className={`iot-w iot-${w.type}`} data-widget={w.type} data-topic={w.topic}>
              <div className="iot-w-head"><b>{w.title || w.topic}</b>{edit && <button className="iot-x" title="Remove" onClick={() => save(widgets.filter((x) => x.id !== w.id))}>×</button>}</div>
              {w.type === 'gauge' && <Gauge v={v} min={w.min ?? 0} max={w.max ?? 100} unit={w.unit} />}
              {w.type === 'chart' && <Chart pts={net.history.get(w.topic) || []} />}
              {w.type === 'value' && <div className="iot-val">{p ?? '—'}<small>{w.unit}</small></div>}
              {w.type === 'led' && <div className={`iot-led${truthyPayload(p) ? ' on' : ''}`} />}
              {w.type === 'switch' && <label className="iot-switch"><input type="checkbox" checked={truthyPayload(p)} onChange={(e) => pub(w.topic, e.target.checked ? w.on || 'ON' : w.off || 'OFF')} /><i /><span>{truthyPayload(p) ? w.on || 'ON' : w.off || 'OFF'}</span></label>}
              {w.type === 'slider' && <div className="iot-slider"><input type="range" min={w.min ?? 0} max={w.max ?? 100} value={v ?? w.min ?? 0} onChange={(e) => pub(w.topic, e.target.value)} /><span>{v ?? '—'}{w.unit}</span></div>}
              {w.type === 'button' && <button className="iot-press" onClick={() => pub(w.topic, w.payload || 'PRESS')}>{w.payload || 'PRESS'}</button>}
              <div className="iot-topic">{w.topic}</div>
            </div>
          );
        })}
      </div>
      {edit && (
        <form className="iot-add" onSubmit={(e) => { e.preventDefault(); if (!draft.topic.trim()) return; save([...widgets, { ...draft, id: `w${Date.now().toString(36)}`, topic: draft.topic.trim() }]); setDraft({ ...draft, title: '', topic: '' }); }}>
          <b>Add a widget</b>
          <label>Type <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as Widget['type'] })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Topic <input value={draft.topic} onChange={(e) => setDraft({ ...draft, topic: e.target.value })} placeholder="home/room/temp" list="iot-topics" onKeyDown={(e) => e.stopPropagation()} /></label>
          <datalist id="iot-topics">{[...net.topics.keys()].map((t: string) => <option key={t} value={t} />)}</datalist>
          <label>Title <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Room temperature" onKeyDown={(e) => e.stopPropagation()} /></label>
          {(draft.type === 'gauge' || draft.type === 'slider') && <div className="iot-row"><label>Min <input type="number" value={draft.min} onChange={(e) => setDraft({ ...draft, min: +e.target.value })} /></label><label>Max <input type="number" value={draft.max} onChange={(e) => setDraft({ ...draft, max: +e.target.value })} /></label></div>}
          {(draft.type === 'gauge' || draft.type === 'value' || draft.type === 'slider') && <label>Unit <input value={draft.unit || ''} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} placeholder="°C" onKeyDown={(e) => e.stopPropagation()} /></label>}
          {draft.type === 'switch' && <div className="iot-row"><label>On payload <input value={draft.on || 'ON'} onChange={(e) => setDraft({ ...draft, on: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></label><label>Off payload <input value={draft.off || 'OFF'} onChange={(e) => setDraft({ ...draft, off: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></label></div>}
          {draft.type === 'button' && <label>Payload <input value={draft.payload || 'PRESS'} onChange={(e) => setDraft({ ...draft, payload: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></label>}
          <button className="iot-btn primary" type="submit">Add</button>
        </form>
      )}
    </div>
  );
}

function Mqtt({ app }: { app: AnyApp }) {
  const net = (app.sim as any).net;
  const [topic, setTopic] = useState('');
  const [payload, setPayload] = useState('');
  const [retain, setRetain] = useState(false);
  const rows = [...net.topics.entries()].sort((a: any, b: any) => (a[0] < b[0] ? -1 : 1));
  const log = net.log.filter((p: any) => p.proto === 'MQTT').slice(-60).reverse();
  return (
    <div className="iot-mqtt">
      <div className="iot-sec">Topics <span className="iot-count">{rows.length}</span></div>
      {!rows.length && <div className="iot-empty">No messages yet. Boards publish with PubSubClient (C++), umqtt (MicroPython) or paho-mqtt (Raspberry Pi) to broker.local.</div>}
      {rows.map(([t, v]: any) => (
        <div key={t} className="iot-topicrow" data-mqtt-topic={t} onClick={() => setTopic(t)} title="Click to publish to this topic">
          <span className="iot-t">{t}</span><span className="iot-p">{v.payload}</span><span className="iot-meta">{v.retained ? 'retained · ' : ''}{v.count}×</span>
        </div>
      ))}
      <form className="iot-add" onSubmit={(e) => { e.preventDefault(); if (!topic.trim()) return; if (!app.sim.running) { app.toast('Run the simulation first.', 'warn'); return; } net.publishFrom('MQTT explorer', topic.trim(), payload, retain); app.changed(); }}>
        <b>Publish</b>
        <label>Topic <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="home/led/set" onKeyDown={(e) => e.stopPropagation()} /></label>
        <label>Payload <input value={payload} onChange={(e) => setPayload(e.target.value)} placeholder="ON" onKeyDown={(e) => e.stopPropagation()} /></label>
        <label className="iot-chk"><input type="checkbox" checked={retain} onChange={(e) => setRetain(e.target.checked)} /> Retain</label>
        <button className="iot-btn primary" type="submit">Publish</button>
      </form>
      <div className="iot-sec">Broker log</div>
      <div className="iot-log">{log.map((p: any, i: number) => <div key={i}><span>{(p.t / 1000).toFixed(2)} s</span> {p.src}: {p.info}</div>)}</div>
    </div>
  );
}

function Network({ app }: { app: AnyApp }) {
  const net = (app.sim as any).net;
  const aps = net.aps();
  const [filter, setFilter] = useState('');
  const setAps = (list: any[]) => app.store.mutate((st: any) => { st.net = { ...(st.net || {}), aps: list }; }, { reason: 'meta' });
  const hosts = [...net.hosts.values()].filter((h: any) => h.kind === 'board');
  const log = net.log.filter((p: any) => !filter || p.proto === filter).slice(-150).reverse();
  return (
    <div className="iot-net">
      <div className="iot-sec">WiFi networks</div>
      {aps.map((a: any, i: number) => (
        <div key={i} className="iot-ap">
          <input value={a.ssid} aria-label="Network name (SSID)" onChange={(e) => setAps(aps.map((x: any, k: number) => (k === i ? { ...x, ssid: e.target.value } : x)))} onKeyDown={(e) => e.stopPropagation()} />
          <input value={a.pass} aria-label="Password" placeholder="(open)" onChange={(e) => setAps(aps.map((x: any, k: number) => (k === i ? { ...x, pass: e.target.value } : x)))} onKeyDown={(e) => e.stopPropagation()} />
          <label className="iot-chk" title="Devices on this network can reach the simulated internet services"><input type="checkbox" checked={a.internet} onChange={(e) => setAps(aps.map((x: any, k: number) => (k === i ? { ...x, internet: e.target.checked } : x)))} /> Internet</label>
          {aps.length > 1 && <button className="iot-x" onClick={() => setAps(aps.filter((_: any, k: number) => k !== i))}>×</button>}
        </div>
      ))}
      <button className="iot-btn" onClick={() => setAps([...aps, { ssid: `Network-${aps.length + 1}`, pass: '', internet: false, rssi: -60 }])}>+ Add a network</button>
      <div className="iot-hint">Code joins with WiFi.begin("{aps[0]?.ssid}", "{aps[0]?.pass}") · broker.local:1883 · simulated internet: {SERVICE_NAMES.join(', ')}</div>
      <div className="iot-sec">Devices</div>
      {!hosts.length && <div className="iot-empty">No board on the network yet.</div>}
      {hosts.map((h: any) => (
        <div key={h.id} className="iot-host" data-host={h.label}>
          <span className={`iot-dot`} data-on={h.state === 'connected' ? '1' : h.state === 'connecting' ? '2' : '0'} />
          <b>{h.label}</b><span>{h.state === 'connected' ? h.ip : h.state === 'connecting' ? 'connecting…' : h.state === 'failed' ? 'wrong password' : h.state === 'nossid' ? 'network not found' : 'off'}</span>
          <span className="iot-meta">{h.name}.local{h.state === 'connected' && h.rssi ? ` · ${h.rssi} dBm` : ''}</span>
          {h.state === 'connected' && <button className="iot-btn" onClick={() => app.run('view.browser', `http://${h.ip}/`)} title="Open this device in the web browser view">Open</button>}
        </div>
      ))}
      <div className="iot-sec">Packets <select value={filter} onChange={(e) => setFilter(e.target.value)}>{['', 'WiFi', 'DHCP', 'DNS', 'TCP', 'UDP', 'HTTP', 'MQTT'].map((p) => <option key={p} value={p}>{p || 'All'}</option>)}</select></div>
      <div className="iot-log">{log.map((p: any, i: number) => <div key={i}><span>{(p.t / 1000).toFixed(3)} s</span> <em>{p.proto}</em> {p.src} → {p.dst}: {p.info}</div>)}</div>
    </div>
  );
}

export function IotPanel({ app: a }: { app: App }) {
  const app = useApp(a) as AnyApp;
  const [tab, setTab] = useState<'dash' | 'mqtt' | 'net'>('dash');
  return (
    <div className="iot">
      <div className="iot-tabs">{([['dash', 'Dashboard'], ['mqtt', 'MQTT'], ['net', 'Network']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} data-iot-tab={k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'dash' && <Dashboard app={app} />}
      {tab === 'mqtt' && <Mqtt app={app} />}
      {tab === 'net' && <Network app={app} />}
    </div>
  );
}
