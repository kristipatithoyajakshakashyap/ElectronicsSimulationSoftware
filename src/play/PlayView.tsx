// The Play area widget: the 3D test world plus its heads-up display (arena, camera, reset, pause, full screen,
// telemetry of the robot). Placed by the workspaces like the other widgets.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ARENAS } from './arenas.ts';
import { PlayArea, type CamMode, type PlayOptions } from './PlayArea.ts';
import { icon } from '../ui/icons.js';

const Icon = ({ name, size = 15 }: { name: string; size?: number }) => <span className="ico" dangerouslySetInnerHTML={{ __html: icon(name, size) }} />;

function Hud({ area, sub, ver, setArena }: { area: PlayArea; sub: (fn: () => void) => () => void; ver: () => number; setArena: (id: string) => void }) {
  useSyncExternalStore(sub, ver);
  const [help, setHelp] = useState(false);
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => { const f = () => { setFull(!!document.fullscreenElement); setTimeout(() => area.resize(), 50); }; document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, [area]);
  const tel = area.telemetry();
  const running = area.opts.sim()?.running;
  return (
    <>
      <div className="play-bar">
        <label className="play-field" title="Test arena">
          <Icon name="layers" />
          <select value={area.arena.id} onChange={(e) => setArena(e.target.value)}>
            {ARENAS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <div className="play-seg" role="radiogroup" aria-label="Camera">
          {(['orbit', 'chase', 'top', 'fpv'] as CamMode[]).map((m) => (
            <button key={m} className={area.camMode === m ? 'on' : ''} role="radio" aria-checked={area.camMode === m} disabled={m !== 'orbit' && !area.robots.length}
              title={{ orbit: 'Free camera: drag to orbit, right-drag to pan, wheel to zoom', chase: 'Follow behind the robot', top: 'Top-down', fpv: 'Robot camera view (first person)' }[m]}
              onClick={() => { area.setCamMode(m); area.opts.onChange?.(); }}>{{ orbit: 'Free', chase: 'Chase', top: 'Top', fpv: area.camRobot() ? 'Camera' : 'FPV' }[m]}</button>
          ))}
        </div>
        <span className="sp" />
        <button className="play-btn" title="Put the robots and objects back at the start" onClick={() => area.reset()}><Icon name="rotate" />Reset</button>
        <button className={`play-btn${area.paused ? ' on' : ''}`} title="Pause / resume the physics" onClick={() => { area.paused = !area.paused; area.opts.onChange?.(); }}><Icon name={area.paused ? 'play' : 'stop'} />{area.paused ? 'Resume' : 'Pause'}</button>
        <select className="play-btn play-quality" title={`Picture quality (now: ${area.gfx.level})`} value={area.gfx.quality}
          onChange={(e) => { area.gfx.setQuality(e.target.value as any); area.render(); area.opts.onChange?.(); }}>
          <option value="auto">Quality: auto</option><option value="high">High (shadows, AO, bloom)</option><option value="medium">Medium</option><option value="low">Low (fast)</option>
        </select>
        <button className="play-btn" title="Help for this arena" onClick={() => setHelp(!help)}><Icon name="info" /></button>
        <button className="play-btn" title={full ? 'Exit full screen (Esc)' : 'Full screen'} onClick={() => area.fullscreen()}><Icon name="maximize" />{full ? 'Exit' : 'Full screen'}</button>
      </div>
      {help && <div className="play-help"><b>{area.arena.name}</b><p>{area.arena.hint}</p><p>Run the code on the bench (F5): the robot here follows it. Sensors read this arena. Use Reset to start over.</p></div>}
      {!area.robots.length && (
        <div className="play-empty">
          <b>No robot on the bench yet</b>
          <p>Add a <b>drone</b>, <b>robot car</b> or <b>robot arm</b> from the Parts library (category Robots), or build one on a frame. It appears here to test with real physics.</p>
        </div>
      )}
      {area.robots.length > 0 && (
        <div className="play-tel">
          <div className="tel-head"><span className={`tel-dot${running ? ' live' : ''}`} />{area.robots[0].name}{area.robots.length > 1 ? ` +${area.robots.length - 1}` : ''}</div>
          {Object.entries(tel).map(([k, v]) => <div key={k} className="tel-row"><span>{k}</span><b>{v}</b></div>)}
          {!running && <div className="tel-note">Press Run to start the code.</div>}
        </div>
      )}
      {area.camRobot() && area.camMode !== 'fpv' && (
        <div className={`play-pip${area.pipOn ? '' : ' off'}`}>
          <div className="pip-bar"><span className="pip-dot" />Camera{area.pipOn ? ' · live' : ''}<span className="sp" />
            <button title={area.pipOn ? 'Hide the camera picture' : 'Show the camera picture'} onClick={() => { area.pipOn = !area.pipOn; area.opts.onChange?.(); }}>{area.pipOn ? '–' : '▢'}</button>
            <button title="Full camera view (FPV)" onClick={() => { area.setCamMode('fpv'); area.opts.onChange?.(); }}>⤢</button>
          </div>
        </div>
      )}
    </>
  );
}

export function createPlayWidget(opts: Omit<PlayOptions, 'onChange'> & { onArena?: (id: string) => void }) {
  const host = document.createElement('div');
  host.className = 'widget-host play-host';
  host.id = 'play-host';
  const listeners = new Set<() => void>();
  let version = 0;
  const changed = () => { version++; for (const l of listeners) l(); };
  const area = new PlayArea(host, { ...opts, onChange: changed });
  const hud = document.createElement('div');
  hud.className = 'play-hud';
  host.append(hud);
  const root = createRoot(hud);
  const sub = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
  const setArena = (id: string) => { area.setArena(id); opts.onArena?.(id); changed(); };
  flushSync(() => root.render(<Hud area={area} sub={sub} ver={() => version} setArena={setArena} />));
  return {
    el: host,
    area,
    show() { area.show(); changed(); },
    hide() { area.hide(); },
    /** The bench changed: robots may have been added, removed or reconfigured. */
    refresh() { area.syncRobots(); changed(); },
    setArena,
  };
}
