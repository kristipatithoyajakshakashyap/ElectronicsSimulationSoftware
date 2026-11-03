import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNetlist, nodeKey } from '../src/circuit/netlist.ts';
import { breadboardPins, breadboardStrips } from '../src/parts/breadboard-layout.js';
import { unoPins, unoInternalNets } from '../src/parts/uno-layout.js';

function breadboardNet(links = []) {
  const pins = breadboardPins();
  const k = (id) => nodeKey('bb', id);
  return buildNetlist({
    nodes: pins.map((p) => k(p.id)),
    groups: breadboardStrips().map((g) => g.map(k)),
    links: links.map(([a, b]) => [k(a), k(b)]),
  });
}

test('breadboard has 830 holes', () => {
  assert.equal(breadboardPins().length, 830);
});

test('column strips connect a-e and f-j but not across the channel', () => {
  const { netOf } = breadboardNet();
  const n = (id) => netOf.get(nodeKey('bb', id));
  assert.equal(n('a1'), n('e1'));
  assert.equal(n('f1'), n('j1'));
  assert.notEqual(n('e1'), n('f1'));
  assert.notEqual(n('a1'), n('a2'));
  assert.equal(n('tp1'), n('tp50'));
  assert.notEqual(n('tp1'), n('tn1'));
});

test('a wire joins two strips into one net', () => {
  const { netOf } = breadboardNet([['a5', 'j9']]);
  assert.equal(netOf.get(nodeKey('bb', 'c5')), netOf.get(nodeKey('bb', 'g9')));
});

test('Uno GND pins are one net, named GND', () => {
  const pins = unoPins();
  const k = (id) => nodeKey('u', id);
  const names = Object.fromEntries(pins.map((p) => [k(p.id), p.net]));
  const { netOf, nets } = buildNetlist({ nodes: pins.map((p) => k(p.id)), groups: unoInternalNets(pins).map((g) => g.map(k)), names });
  const gnd = pins.filter((p) => p.net === 'GND').map((p) => netOf.get(k(p.id)));
  assert.ok(gnd.length >= 4);
  assert.ok(gnd.every((id) => id === gnd[0]));
  assert.equal(nets[gnd[0]].name, 'GND');
  assert.equal(netOf.get(k('ICSP_SCK')), netOf.get(k('D13')));
});

test('Uno header pins are on the 0.1 inch grid with the 160 mil gap at D7/D8', () => {
  const pins = unoPins();
  const x = (id) => pins.find((p) => p.id === id).x;
  assert.ok(Math.abs(x('D12') - x('D13') - 2.54) < 1e-9);
  assert.ok(Math.abs(x('D7') - x('D8') - 4.064) < 1e-9);
});
