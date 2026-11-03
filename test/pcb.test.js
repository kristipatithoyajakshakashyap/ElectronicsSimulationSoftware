// PCB: every example board is placed, fully routed on two layers and passes the clearance check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, exampleProject } from '../src/examples/list.ts';
import { World } from '../src/core/world.ts';
import { makeBoard, drc } from '../src/pcb/pcb.ts';

for (const e of EXAMPLES) {
  test(`PCB of example ${e.id}: routed, DRC clean`, () => {
    const p = exampleProject(e);
    const b = makeBoard(p, new World({ state: p }));
    assert.ok(b.comps.length >= 1, 'has components');
    assert.equal(b.unrouted.length, 0, 'every connection routed');
    const errs = drc(b);
    assert.deepEqual(errs.slice(0, 5).map((x) => x.text), [], 'DRC clean');
  });
}
