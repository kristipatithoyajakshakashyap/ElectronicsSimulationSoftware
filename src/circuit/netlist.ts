// Builds electrical nets from pins, wires, inserted leads and part-internal connections (pure).

export const nodeKey = (partId: string, pinId: string) => `${partId}:${pinId}`;

export interface Net { id: number; name: string; named: string[]; nodes: string[] }
export interface Netlist { netOf: Map<string, number>; nets: Net[] }

class UnionFind {
  parent = new Map<string, string>();
  find(a: string): string {
    if (!this.parent.has(a)) this.parent.set(a, a);
    let root = a;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    while (this.parent.get(a) !== root) { const next = this.parent.get(a)!; this.parent.set(a, root); a = next; }
    return root;
  }
  union(a: string, b: string) { this.parent.set(this.find(a), this.find(b)); }
}

/**
 * @param {object} input
 * @param {string[]} input.nodes          every node key
 * @param {string[][]} input.groups       node keys tied together inside parts (breadboard strips, GND pins...)
 * @param {[string,string][]} input.links pairs joined by wires or by leads sitting in sockets
 * @param {Record<string,string>} [input.names] node key -> net name candidate (e.g. "GND", "D13")
 * @returns {{ netOf: Map<string, number>, nets: { id: number, name: string, nodes: string[] }[] }}
 */
export function buildNetlist({ nodes, groups = [], links = [], names = {} }: { nodes: string[]; groups?: string[][]; links?: [string, string][]; names?: Record<string, string> }): Netlist {
  const uf = new UnionFind();
  for (const n of nodes) uf.find(n);
  for (const g of groups) for (let i = 1; i < g.length; i++) uf.union(g[0], g[i]);
  for (const [a, b] of links) uf.union(a, b);

  const byRoot = new Map<string, string[]>();
  for (const n of nodes) {
    const r = uf.find(n);
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r)!.push(n);
  }

  const netOf = new Map<string, number>();
  const nets: Net[] = [];
  let anon = 1;
  for (const members of byRoot.values()) {
    const id = nets.length;
    const named = [...new Set(members.map((n) => names[n]).filter(Boolean))].sort(byPriority);
    nets.push({ id, name: named.length ? named.join(' / ') : `Net ${anon++}`, named, nodes: members });
    for (const n of members) netOf.set(n, id);
  }
  return { netOf, nets };
}

const PRIORITY = ['GND', '5V', '3V3', 'VIN'];
function byPriority(a: string, b: string) {
  const pa = PRIORITY.indexOf(a), pb = PRIORITY.indexOf(b);
  return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb) || a.localeCompare(b, 'en', { numeric: true });
}
