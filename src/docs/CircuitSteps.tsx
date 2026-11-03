// Step-by-step build with a 2D circuit picture after every step (the parts the step adds are outlined), and
// the wires of each step listed. Used by the examples, the Build guide and the robot docs (```circuit block).
import { useMemo } from 'react';
import { CircuitDiagram } from './CircuitDiagram.tsx';
import { displayName } from '../core/world.ts';
import { robotComponents } from '../robots/components.ts';
import type { Build } from '../examples/build.ts';

export function CircuitSteps({ build, first = 1 }: { build: Build; first?: number }) {
  const steps = useMemo(() => build.steps.map((s, i) => ({ s, project: build.upTo(i), hi: new Set([...s.parts, ...s.wires]) })), [build]);
  const name = (id: string) => displayName(build.p.parts[id]);
  return (
    <>
      {steps.map(({ s, project, hi }, i) => (
        <section key={i} className="ex-step">
          <h3>{`Step ${i + first}: ${s.title}`}</h3>
          {s.text && <p>{s.text}</p>}
          <CircuitDiagram project={project} highlight={hi} />
          {s.wires.length > 0 && (
            <details>
              <summary>{`${s.wires.length} wire${s.wires.length === 1 ? '' : 's'} in this step`}</summary>
              <ul>{s.wires.map((id) => { const w = build.p.wires[id]; return <li key={id}>{`${name(w.a.part)} ${w.a.pin} → ${name(w.b.part)} ${w.b.pin} (${w.color})`}</li>; })}</ul>
            </details>
          )}
        </section>
      ))}
    </>
  );
}

const robotBuilds = new Map<string, any>();
/** ```circuit {"robot": "robot-car", "props": {...}} — the robot built from components, step by step. */
export function RobotCircuitSteps({ spec }: { spec: { robot: string; props?: Record<string, any>; lang?: 'cpp' | 'python' } }) {
  const key = JSON.stringify(spec);
  if (!robotBuilds.has(key)) robotBuilds.set(key, robotComponents(spec.robot, spec.props || {}, 0, 0, '', spec.lang));
  const r = robotBuilds.get(key);
  if ('error' in r) return <div className="md-note tip"><p>{r.error}</p></div>;
  return <CircuitSteps build={r.build} />;
}
