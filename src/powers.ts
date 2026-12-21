// Force power and signature ability trees: boxes span 1-4 columns; joins are per cell.
import type { AbilityNode, AbilityTree } from "./dataset";

export const nodeId = (n: AbilityNode) => `${n.row},${n.col}`;

/** Which node covers cell (r, c)? */
function nodeAt(t: AbilityTree, r: number, c: number) {
  return t.nodes.find((n) => n.row === r && c >= n.col && c < n.col + n.span);
}

/** Nodes joined to n by a connector. */
export function joined(t: AbilityTree, n: AbilityNode): AbilityNode[] {
  const out = new Set<AbilityNode>();
  for (let c = n.col; c < n.col + n.span; c++) {
    if (n.row > 0 && t.down[n.row - 1]?.[c]) { const m = nodeAt(t, n.row - 1, c); if (m) out.add(m); }
    if (t.down[n.row]?.[c]) { const m = nodeAt(t, n.row + 1, c); if (m) out.add(m); }
  }
  if (n.col > 0 && t.right[n.row]?.[n.col - 1]) { const m = nodeAt(t, n.row, n.col - 1); if (m) out.add(m); }
  const last = n.col + n.span - 1;
  if (last < 3 && t.right[n.row]?.[last]) { const m = nodeAt(t, n.row, last + 1); if (m) out.add(m); }
  out.delete(n);
  return [...out];
}

/** Bought boxes reachable from the top row through bought, joined boxes. */
export function connected(t: AbilityTree, owned: string[]): Set<string> {
  const own = new Set(owned);
  const seen = new Set<string>();
  const stack = t.nodes.filter((n) => n.row === 0 && own.has(nodeId(n)));
  while (stack.length) {
    const n = stack.pop()!;
    if (seen.has(nodeId(n))) continue;
    seen.add(nodeId(n));
    for (const m of joined(t, n)) if (own.has(nodeId(m)) && !seen.has(nodeId(m))) stack.push(m);
  }
  return seen;
}

export function buyable(t: AbilityTree, owned: string[], n: AbilityNode) {
  return n.row === 0 || connected(t, [...owned, nodeId(n)]).has(nodeId(n));
}

export function treeCost(t: AbilityTree | undefined, owned: string[]) {
  if (!t) return 0;
  return t.nodes.filter((n) => owned.includes(nodeId(n))).reduce((a, n) => a + n.cost, 0);
}
