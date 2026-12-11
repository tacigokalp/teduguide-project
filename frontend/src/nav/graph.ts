/**
 * Walking-graph helpers shared by the mock API (route answers), the phone helpers
 * (MapMatcher, B-13) and the graph editor (B-06).
 *
 * The real route engine is Area A's (A7–A9, Python). This TypeScript copy follows the same rules
 * (Project.md §11 A8/A9) so the mock answers look like the real ones:
 *   cost = metres; stairs +8 per floor; lift +10; step-free mode forbids non-accessible nodes/edges.
 */
import type { NavEdge, NavGraph, NavNode, Route, RouteStep } from '../api/types';

export interface Indexed {
  graph: NavGraph;
  nodes: Map<string, NavNode>;
  adj: Map<string, { to: string; edge: NavEdge }[]>;
}

export function indexGraph(graph: NavGraph): Indexed {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const adj = new Map<string, { to: string; edge: NavEdge }[]>();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) {
    if (!nodes.has(e.from) || !nodes.has(e.to)) continue;
    adj.get(e.from)!.push({ to: e.to, edge: e });
    adj.get(e.to)!.push({ to: e.from, edge: e });
  }
  return { graph, nodes, adj };
}

export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function edgeCost(g: Indexed, from: string, to: string, e: NavEdge, accessible: boolean): number | null {
  if (accessible && (!e.accessible || !g.nodes.get(from)!.accessible || !g.nodes.get(to)!.accessible)) return null;
  let c = e.weightM;
  const floors = Math.abs(g.nodes.get(from)!.floor - g.nodes.get(to)!.floor);
  if (e.kind === 'stairs') c += 8 * Math.max(1, floors);
  if (e.kind === 'elevator') c += 10;
  return c;
}

/** A* (heuristic = straight line on the same floor, else 0). Returns node ids or null. */
export function shortestPath(g: Indexed, start: string, goal: string, accessible = false): string[] | null {
  if (!g.nodes.has(start) || !g.nodes.has(goal)) return null;
  const goalNode = g.nodes.get(goal)!;
  const h = (id: string) => {
    const n = g.nodes.get(id)!;
    return n.floor === goalNode.floor ? dist(n, goalNode) : 0;
  };
  const gScore = new Map<string, number>([[start, 0]]);
  const came = new Map<string, string>();
  const open = new Set([start]);
  const f = new Map<string, number>([[start, h(start)]]);
  while (open.size) {
    let cur = '';
    let best = Infinity;
    for (const id of open) {
      const v = f.get(id) ?? Infinity;
      if (v < best) {
        best = v;
        cur = id;
      }
    }
    if (cur === goal) {
      const path = [cur];
      while (came.has(path[0])) path.unshift(came.get(path[0])!);
      return path;
    }
    open.delete(cur);
    for (const { to, edge } of g.adj.get(cur) ?? []) {
      const c = edgeCost(g, cur, to, edge, accessible);
      if (c === null) continue;
      const tentative = gScore.get(cur)! + c;
      if (tentative < (gScore.get(to) ?? Infinity)) {
        came.set(to, cur);
        gScore.set(to, tentative);
        f.set(to, tentative + h(to));
        open.add(to);
      }
    }
  }
  return null;
}

export function nearestNode(g: Indexed, floor: number, x: number, y: number, maxDist = 10): NavNode | null {
  let best: NavNode | null = null;
  let bd = maxDist;
  for (const n of g.graph.nodes) {
    if (n.floor !== floor) continue;
    const d = dist(n, { x, y });
    if (d <= bd) {
      bd = d;
      best = n;
    }
  }
  return best;
}

export function doorNodeFor(g: Indexed, code: string): NavNode | null {
  return g.graph.nodes.find((n) => n.kind === 'door' && n.room === code) ?? null;
}

const heading = (a: NavNode, b: NavNode) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
const turnAngle = (h1: number, h2: number) => ((h2 - h1 + 540) % 360) - 180;

function edgeBetween(g: Indexed, a: string, b: string): NavEdge {
  return g.adj.get(a)!.find((x) => x.to === b)!.edge;
}

/**
 * Turn a node path into turn-by-turn steps (Project.md §11 A9, simplified):
 * group nodes into straight segments (direction change < 30°), one step per stairs/lift ride,
 * a turn word on the step that starts after a bend, and a final "arrive" step.
 */
export function routeFromPath(g: Indexed, path: string[], destinationName: string, accessible = false): Route {
  const steps: RouteStep[] = [];
  const nodes = path.map((id) => g.nodes.get(id)!);
  let i = 0;
  let prevHeading: number | null = null;
  while (i < nodes.length - 1) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const e = edgeBetween(g, a.id, b.id);
    if (e.kind === 'stairs' || e.kind === 'elevator') {
      // merge consecutive vertical edges of the same kind
      let j = i + 1;
      while (j < nodes.length - 1 && edgeBetween(g, nodes[j].id, nodes[j + 1].id).kind === e.kind) j++;
      const floors = nodes[j].floor - a.floor;
      const dir = floors > 0 ? 'up' : 'down';
      const n = Math.abs(floors);
      const lift = e.kind === 'elevator';
      steps.push({
        index: steps.length,
        type: lift ? 'elevator' : 'stairs',
        text: lift
          ? `Take the lift ${dir} to floor ${nodes[j].floor}`
          : `Take the stairs ${dir} ${n} floor${n > 1 ? 's' : ''}`,
        textTr: lift
          ? `Asansörle ${nodes[j].floor}. kata ${floors > 0 ? 'çıkın' : 'inin'}`
          : `Merdivenden ${n} kat ${floors > 0 ? 'çıkın' : 'inin'}`,
        distanceM: 0,
        floor: a.floor,
        turn: null,
        polyline: [[a.x, a.y]],
      });
      prevHeading = null;
      i = j;
      continue;
    }
    // straight walking segment
    const h0 = heading(a, b);
    let j = i + 1;
    while (j < nodes.length - 1) {
      const e2 = edgeBetween(g, nodes[j].id, nodes[j + 1].id);
      if (e2.kind === 'stairs' || e2.kind === 'elevator') break;
      if (Math.abs(turnAngle(h0, heading(nodes[j], nodes[j + 1]))) >= 30) break;
      j++;
    }
    const seg = nodes.slice(i, j + 1);
    let d = 0;
    for (let k = 1; k < seg.length; k++) d += dist(seg[k - 1], seg[k]);
    let turn: RouteStep['turn'] = null;
    if (prevHeading !== null) {
      const t = turnAngle(prevHeading, h0);
      turn = Math.abs(t) < 30 ? 'straight' : t > 0 ? 'left' : 'right';
    }
    const m = Math.round(d);
    const turnEn = turn === 'left' ? 'Turn left and walk' : turn === 'right' ? 'Turn right and walk' : 'Walk';
    const turnTr = turn === 'left' ? 'Sola dönün ve' : turn === 'right' ? 'Sağa dönün ve' : '';
    if (d >= 1 || steps.length === 0) {
      steps.push({
        index: steps.length,
        type: turn === 'left' || turn === 'right' ? 'turn' : 'walk',
        text: `${turnEn} ${m} m`,
        textTr: `${turnTr} ${m} m yürüyün`.trim(),
        distanceM: Math.round(d * 10) / 10,
        floor: a.floor,
        turn,
        polyline: seg.map((n) => [n.x, n.y] as [number, number]),
      });
    }
    prevHeading = heading(seg[seg.length - 2], seg[seg.length - 1]);
    i = j;
  }
  const last = nodes[nodes.length - 1];
  steps.push({
    index: steps.length,
    type: 'arrive',
    text: `You have arrived at ${destinationName}`,
    textTr: `${destinationName} konumuna vardınız`,
    distanceM: 0,
    floor: last.floor,
    turn: null,
    polyline: [[last.x, last.y]],
  });
  // A9 rule 4: walking pieces shorter than 2 m (e.g. door -> corridor) are merged into the next walking step
  for (let k = steps.length - 2; k >= 0; k--) {
    const s = steps[k];
    const n = steps[k + 1];
    if ((s.type === 'walk' || s.type === 'turn') && s.distanceM < 2 && (n.type === 'walk' || n.type === 'turn')) {
      const d = Math.round((s.distanceM + n.distanceM) * 10) / 10;
      const turn = s.type === 'turn' ? s : n;
      steps.splice(k, 2, {
        ...n,
        type: turn.type,
        turn: turn.turn,
        text: turn.text.replace(/\d+ m$/, `${Math.round(d)} m`),
        textTr: turn.textTr.replace(/\d+ m/, `${Math.round(d)} m`),
        distanceM: d,
        polyline: [...s.polyline, ...n.polyline.slice(1)],
      });
    }
  }
  // ...and a tiny last piece (corridor -> into the room) is merged into the walking step before it
  for (let k = steps.length - 1; k >= 1; k--) {
    const s = steps[k];
    const p = steps[k - 1];
    if ((s.type === 'walk' || s.type === 'turn') && s.distanceM < 2 && (p.type === 'walk' || p.type === 'turn')) {
      const d = Math.round((s.distanceM + p.distanceM) * 10) / 10;
      steps.splice(k - 1, 2, {
        ...p,
        text: p.text.replace(/\d+ m$/, `${Math.round(d)} m`),
        textTr: p.textTr.replace(/\d+ m/, `${Math.round(d)} m`),
        distanceM: d,
        polyline: [...p.polyline, ...s.polyline.slice(1)],
      });
    }
  }
  const distanceM = Math.round(steps.reduce((s, x) => s + x.distanceM, 0) * 10) / 10;
  const stairFlights = steps.filter((s) => s.type === 'stairs').length;
  const lifts = steps.filter((s) => s.type === 'elevator').length;
  const speed = accessible ? 0.9 : 1.2;
  return {
    distanceM,
    etaSec: Math.round(distanceM / speed + 6 * stairFlights + 30 * lifts),
    floorsInvolved: [...new Set(nodes.map((n) => n.floor))],
    accessible,
    steps: steps.map((s, k) => ({ ...s, index: k })),
  };
}

// ---------- geometry used by MapMatcher and live navigation ----------

export interface Projection {
  x: number;
  y: number;
  distance: number; // from the point to the line
  along: number; // metres from the start of the polyline to the projected point
  length: number; // total polyline length
}

export function projectOnPolyline(p: { x: number; y: number }, line: [number, number][]): Projection {
  if (line.length === 1) {
    const [x, y] = line[0];
    return { x, y, distance: dist(p, { x, y }), along: 0, length: 0 };
  }
  let best: Projection | null = null;
  let acc = 0;
  let total = 0;
  for (let k = 1; k < line.length; k++) total += Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
  for (let k = 1; k < line.length; k++) {
    const [ax, ay] = line[k - 1];
    const [bx, by] = line[k];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len2));
    const x = ax + t * dx;
    const y = ay + t * dy;
    const d = Math.hypot(p.x - x, p.y - y);
    const segLen = Math.sqrt(len2);
    if (!best || d < best.distance) best = { x, y, distance: d, along: acc + t * segLen, length: total };
    acc += segLen;
  }
  return best!;
}

/** Nearest point on any walkable edge of the given floor. */
export function nearestEdgePoint(g: Indexed, floor: number, x: number, y: number): Projection & { edge: NavEdge } | null {
  let best: (Projection & { edge: NavEdge }) | null = null;
  for (const e of g.graph.edges) {
    const a = g.nodes.get(e.from);
    const b = g.nodes.get(e.to);
    if (!a || !b || a.floor !== floor || b.floor !== floor) continue;
    const pr = projectOnPolyline({ x, y }, [
      [a.x, a.y],
      [b.x, b.y],
    ]);
    if (!best || pr.distance < best.distance) best = { ...pr, edge: e };
  }
  return best;
}
