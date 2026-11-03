// Build guide (Docs): choose what to build (robot car, robot arm, drone), the microcontroller, the language and
// the main options — the guide below is generated for exactly that choice: parts, 2D wiring diagram,
// step-by-step wiring, the program and how to test it.
import { useState } from 'react';
import { Markdown } from './md.tsx';
import { CONTROLLERS, type ControllerId } from '../robots/common.ts';
import { carCfg } from '../robots/car.ts';
import { carScratchGuide } from '../robots/car-guide.ts';
import { robotGuides } from './robot-guides.ts';
import { RobotCircuitSteps } from './CircuitSteps.tsx';

const TYPE: Record<Kind, Record<ControllerId, string>> = {
  car: { uno: 'robot-car', esp32: 'robot-car-esp32', pico: 'robot-car-pico', rpi: 'robot-car-rpi' },
  arm: { uno: 'robot-arm', esp32: 'robot-arm-esp32', pico: 'robot-arm-pico', rpi: 'robot-arm-rpi' },
  drone: { uno: 'robot-drone', esp32: 'robot-drone-esp32', pico: 'robot-drone-pico', rpi: 'robot-drone-rpi' },
};

type Kind = 'car' | 'arm' | 'drone';
const LS = 'openbench.buildguide';
const load = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } };

export function BuildGuide() {
  const saved = load();
  const [kind, setKind] = useState<Kind>(saved.kind || 'car');
  const [ctrl, setCtrl] = useState<ControllerId>(saved.ctrl || 'uno');
  const c = CONTROLLERS[ctrl];
  const [lang, setLang] = useState<string>(saved.lang && c.langs.includes(saved.lang) ? saved.lang : c.langs[0]);
  const [opt, setOpt] = useState<Record<string, any>>(saved.opt || { drive: '2wd', driver: 'l298n', line: 3, sonar: true, scan: false });
  const save = (k: Kind, cc: ControllerId, l: string, o: Record<string, any>) => { try { localStorage.setItem(LS, JSON.stringify({ kind: k, ctrl: cc, lang: l, opt: o })); } catch { /* storage off */ } };
  const setC = (v: ControllerId) => { const l = CONTROLLERS[v].langs.includes(lang as any) ? lang : CONTROLLERS[v].langs[0]; setCtrl(v); setLang(l); save(kind, v, l, opt); };
  const setO = (k: string, v: any) => { const o = { ...opt, [k]: v }; setOpt(o); save(kind, ctrl, lang, o); };
  const langName = (l: string) => (l === 'cpp' ? 'C++ (Arduino)' : ctrl === 'rpi' ? 'Python 3' : 'MicroPython');
  const text = kind === 'car'
    ? carScratchGuide(carCfg({ ...opt, style: opt.drive === '4wd' ? 'smart4wd' : 'edu2wd', mode: 'kit' }, ctrl), lang)
    : robotGuides[kind]?.(ctrl, lang, opt) ?? '';
  return (
    <div className="build-guide">
      <div className="bg-pick">
        <div className="bg-title">What do you want to build?</div>
        <div className="bg-cards" role="radiogroup">
          {([['car', 'Robot car', '2WD / 4WD, line follower, obstacle avoider'], ['arm', 'Robot arm', '4–6 servos, pick and place'], ['drone', 'Drone', '4 / 6 rotors, hover and fly']] as const).map(([k, t, s]) => (
            <button key={k} role="radio" aria-checked={kind === k} className={`bg-card${kind === k ? ' on' : ''}`} onClick={() => { setKind(k); save(k, ctrl, lang, opt); }}><b>{t}</b><span>{s}</span></button>
          ))}
        </div>
        <div className="bg-row">
          <label>Microcontroller
            <select value={ctrl} onChange={(e) => setC(e.target.value as ControllerId)}>
              {Object.values(CONTROLLERS).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </label>
          <label>Language
            <select value={lang} onChange={(e) => { setLang(e.target.value); save(kind, ctrl, e.target.value, opt); }}>
              {c.langs.map((l) => <option key={l} value={l}>{langName(l)}</option>)}
            </select>
          </label>
        </div>
        {kind === 'car' && (
          <div className="bg-row">
            <label>Wheels
              <select value={opt.drive} onChange={(e) => setO('drive', e.target.value)}><option value="2wd">2WD + caster</option><option value="4wd">4WD</option></select>
            </label>
            <label>Motor driver
              <select value={opt.driver} onChange={(e) => setO('driver', e.target.value)}><option value="l298n">L298N</option><option value="tb6612">TB6612FNG</option><option value="drv8833">DRV8833</option></select>
            </label>
            <label>Line sensors
              <select value={opt.line} onChange={(e) => setO('line', Number(e.target.value))}><option value={0}>None</option><option value={3}>3 sensors</option><option value={5}>5-channel</option></select>
            </label>
            <label className="bg-check"><input type="checkbox" checked={!!opt.sonar} onChange={(e) => setO('sonar', e.target.checked)} /> Ultrasonic</label>
            <label className="bg-check"><input type="checkbox" checked={!!opt.scan} disabled={!opt.sonar} onChange={(e) => setO('scan', e.target.checked)} /> on a servo</label>
          </div>
        )}
        {kind === 'arm' && (
          <div className="bg-row">
            <label>Arm
              <select value={opt.armStyle || 'desk4'} onChange={(e) => setO('armStyle', e.target.value)}><option value="desk4">SG90 micro servos</option><option value="servo6">MG996R metal gear</option></select>
            </label>
            <label>Degrees of freedom
              <select value={opt.dof || 4} onChange={(e) => setO('dof', Number(e.target.value))}><option value={4}>4</option><option value={5}>5</option><option value={6}>6</option></select>
            </label>
            <label>Gripper
              <select value={opt.gripper || 'claw'} onChange={(e) => setO('gripper', e.target.value)}><option value="claw">Claw</option><option value="parallel">Parallel jaw</option><option value="vacuum">Vacuum cup</option></select>
            </label>
            <label>Servo driver
              <select value={opt.armDriver || 'direct'} onChange={(e) => setO('armDriver', e.target.value)}><option value="direct">Board pins</option><option value="pca9685">PCA9685</option></select>
            </label>
          </div>
        )}
        {kind === 'drone' && (
          <div className="bg-row">
            <label>Rotors
              <select value={opt.rotors || 4} onChange={(e) => setO('rotors', Number(e.target.value))}><option value={4}>4 — quadcopter</option><option value={5}>5 — pentacopter</option><option value={6}>6 — hexacopter</option></select>
            </label>
          </div>
        )}
        {kind !== 'car' && robotGuides[kind]?.options?.(opt, setO)}
      </div>
      <Markdown text={text} />
      <h2>Build it step by step (2D circuit)</h2>
      <p>The same robot built from separate components, one step at a time: the parts each step adds are outlined in the picture.</p>
      <RobotCircuitSteps spec={{ robot: TYPE[kind][ctrl], props: kind === 'car' ? { ...opt, style: opt.drive === '4wd' ? 'smart4wd' : 'edu2wd', mode: 'kit' } : { ...opt }, lang: lang as 'cpp' | 'python' }} />
    </div>
  );
}
