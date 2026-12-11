/**
 * B-06: Graph editor (/author/graph), a developer tool for drawing the walking map (B-11).
 *
 * How to use (also shown on the page):
 *   1. pick a floor; the room numbers of the official plan are shown as blue circles
 *   2. choose a tool and click on the plan to add nodes (door nodes take the nearest room's code)
 *   3. "Connect": click two nodes to join them (length = straight distance in metres)
 *   4. "Select": click a node/edge to edit it (accessible flag, ref code) or delete it
 *   5. "Link floors": joins stairs/lifts with the same shaft name on consecutive floors
 *   6. Export -> save the file as data/nav/D.json (the editor also keeps a draft in this browser)
 * Text here is English only: it is a team tool, not part of the user app.
 */
import { useEffect, useMemo, useState } from 'react';
import { CircleMarker, Polyline, Tooltip } from 'react-leaflet';
import { api } from '../../api/client';
import type { EdgeKind, Floor, Location, NavEdge, NavGraph, NavNode, NodeKind } from '../../api/types';
import { Button, Card, ErrorBox, Screen, Spinner } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';
import { FloorMap, FloorSwitcher } from '../../map/FloorMap';
import { dist, indexGraph } from '../../nav/graph';

type Tool = 'select' | 'connect' | 'move' | NodeKind;
const NODE_TOOLS: NodeKind[] = ['corridor', 'junction', 'door', 'stairs', 'elevator', 'entrance'];
const COLOR: Record<NodeKind, string> = {
  corridor: '#ef4444',
  junction: '#a78bfa',
  door: '#f59e0b',
  stairs: '#8b5cf6',
  elevator: '#22c55e',
  entrance: '#06b6d4',
};
const DRAFT_KEY = 'tg.graphEditor.draft';
const round = (v: number) => Math.round(v * 100) / 100;

/** Shaft name of a stairs/lift ref code: "D-2-W-STAIR" -> "W-STAIR". */
export const shaftOf = (ref?: string | null) => (ref ? ref.replace(/^[A-Z]+-?-?\d+-/, '') : null);

/** Pure helper (tested): join stairs/lifts of the same shaft on consecutive floors. */
export function linkFloors(g: NavGraph): NavGraph {
  const edges = [...g.edges];
  const has = (a: string, b: string) => edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  const groups = new Map<string, NavNode[]>();
  for (const n of g.nodes) {
    if (n.kind !== 'stairs' && n.kind !== 'elevator') continue;
    const key = `${n.kind}:${shaftOf(n.refCode) ?? 'unnamed'}`;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  for (const nodes of groups.values()) {
    const sorted = [...nodes].sort((a, b) => a.floor - b.floor);
    for (let i = 1; i < sorted.length; i++) {
      const [a, b] = [sorted[i - 1], sorted[i]];
      if (b.floor - a.floor !== 1 || has(a.id, b.id)) continue;
      const lift = a.kind === 'elevator';
      edges.push({ from: a.id, to: b.id, kind: lift ? 'elevator' : 'stairs', weightM: lift ? 3 : 5, accessible: lift });
    }
  }
  return { ...g, edges };
}

/** Pure helper (tested): rooms of a floor without a door node, and door nodes that cannot reach the first door. */
export function checkFloor(g: NavGraph, rooms: Location[], floor: number) {
  const doors = new Set(g.nodes.filter((n) => n.kind === 'door' && n.room).map((n) => n.room));
  const noDoor = rooms.filter((r) => r.floor === floor && !doors.has(r.code)).map((r) => r.code);
  const idx = indexGraph(g);
  const doorNodes = g.nodes.filter((n) => n.kind === 'door');
  const unreachable: string[] = [];
  if (doorNodes.length) {
    const seen = new Set([doorNodes[0].id]);
    const stack = [doorNodes[0].id];
    while (stack.length) for (const { to } of idx.adj.get(stack.pop()!) ?? []) if (!seen.has(to)) (seen.add(to), stack.push(to));
    for (const d of doorNodes) if (d.floor === floor && !seen.has(d.id)) unreachable.push(d.room ?? d.id);
  }
  return { noDoor, unreachable };
}

function loadDraft(): NavGraph | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as NavGraph) : null;
  } catch {
    return null;
  }
}

export function GraphEditor({ block = 'D' }: { block?: string }) {
  const floors = useAsync(() => api.floors(block), [block]);
  const server = useAsync(() => api.navGraph(block).catch(() => null), [block]);
  const [graph, setGraph] = useState<NavGraph | null>(null);
  const [floor, setFloor] = useState(2);
  const [tool, setTool] = useState<Tool>('select');
  const [pending, setPending] = useState<string | null>(null); // first node in "connect"
  const [selected, setSelected] = useState<{ node?: string; edge?: number } | null>(null);
  const rooms = useAsync(() => api.floorFeatures(block, floor), [block, floor]);

  useEffect(() => {
    if (graph || server.loading) return;
    setGraph(loadDraft() ?? server.data ?? { block, version: 1, nodes: [], edges: [] });
  }, [graph, server.loading, server.data, block]);

  useEffect(() => {
    if (!graph) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(graph));
    } catch {
      // ignore (private mode)
    }
  }, [graph]);

  const nodesHere = useMemo(() => graph?.nodes.filter((n) => n.floor === floor) ?? [], [graph, floor]);
  const byId = useMemo(() => new Map(graph?.nodes.map((n) => [n.id, n]) ?? []), [graph]);
  const check = useMemo(() => (graph && rooms.data ? checkFloor(graph, rooms.data, floor) : null), [graph, rooms.data, floor]);

  if (floors.loading || server.loading || !graph) return <Spinner label="Loading…" />;
  if (floors.error) return <ErrorBox message={floors.error.message} />;
  const current = floors.data?.find((f) => f.floor === floor) as Floor | undefined;

  const update = (fn: (g: NavGraph) => NavGraph) => setGraph((g) => (g ? fn(g) : g));

  const addNode = (x: number, y: number) => {
    if (tool === 'move' && selected?.node) {
      update((g) => ({
        ...g,
        nodes: g.nodes.map((n) => (n.id === selected.node ? { ...n, x: round(x), y: round(y) } : n)),
        edges: g.edges.map((e) => {
          if (e.from !== selected.node && e.to !== selected.node) return e;
          const a = e.from === selected.node ? { x, y } : byId.get(e.from)!;
          const b = e.to === selected.node ? { x, y } : byId.get(e.to)!;
          return e.kind === 'walk' ? { ...e, weightM: round(dist(a, b)) } : e;
        }),
      }));
      return;
    }
    if (!NODE_TOOLS.includes(tool as NodeKind)) return;
    const kind = tool as NodeKind;
    let room: string | null = null;
    if (kind === 'door') {
      const near = (rooms.data ?? []).map((r) => ({ r, d: dist(r, { x, y }) })).sort((a, b) => a.d - b.d)[0];
      room = near && near.d < 8 ? near.r.code : null;
    }
    const id = `${block}${floor}-${kind.slice(0, 3)}-${Date.now().toString(36)}`;
    update((g) => ({
      ...g,
      nodes: [...g.nodes, { id, floor, x: round(x), y: round(y), kind, accessible: kind !== 'stairs', room, refCode: null }],
    }));
    setSelected({ node: id });
  };

  const clickNode = (n: NavNode) => {
    if (tool === 'connect') {
      if (!pending) return setPending(n.id);
      if (pending !== n.id) {
        const a = byId.get(pending)!;
        const kind: EdgeKind = a.floor !== n.floor ? (n.kind === 'elevator' ? 'elevator' : 'stairs') : 'walk';
        update((g) => ({
          ...g,
          edges: [...g.edges, { from: pending, to: n.id, kind, weightM: kind === 'walk' ? round(dist(a, n)) : 5, accessible: a.accessible && n.accessible }],
        }));
      }
      setPending(null);
      return;
    }
    setSelected({ node: n.id });
  };

  const selNode = selected?.node ? byId.get(selected.node) : undefined;
  const selEdge = selected?.edge !== undefined ? graph.edges[selected.edge] : undefined;

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ ...graph, version: (graph.version ?? 0) + 1 }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${block}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file?: File) => {
    if (!file) return;
    setGraph(JSON.parse(await file.text()) as NavGraph);
  };

  return (
    <Screen title="Graph editor" menu={false}>
      <Card className="text-sm text-text2">
        <p>
          Pick a tool, then click the plan. <b>Connect</b>: click two nodes. <b>Select</b>: click a node/line to edit. <b>Move</b>: select a node, then click
          where it should go. Door nodes take the code of the nearest room. Save with <b>Export</b> as <code>data/nav/{block}.json</code>.
        </p>
        {graph.draft && <p className="mt-1 text-orange">This graph is a DRAFT: check every door and every accessible flag.</p>}
      </Card>
      {floors.data && <FloorSwitcher floors={floors.data} current={floor} onChange={setFloor} />}
      <div role="toolbar" aria-label="Tools" className="flex flex-wrap gap-1">
        {(['select', 'move', 'connect', ...NODE_TOOLS] as Tool[]).map((x) => (
          <Button key={x} variant={tool === x ? 'primary' : 'secondary'} aria-pressed={tool === x} className="px-2 text-sm" onClick={() => (setTool(x), setPending(null))}>
            {x}
          </Button>
        ))}
      </div>
      {current && (
        <FloorMap floor={current} rooms={rooms.data ?? []} onMapClick={addNode} className="h-[60vh]" plan>
          {graph.edges.map((e, i) => {
            const a = byId.get(e.from);
            const b = byId.get(e.to);
            if (!a || !b || a.floor !== floor || b.floor !== floor) return null;
            return (
              <Polyline
                key={`${e.from}-${e.to}`}
                positions={[
                  [a.y, a.x],
                  [b.y, b.x],
                ]}
                pathOptions={{ color: selected?.edge === i ? '#06b6d4' : e.accessible ? '#ef4444' : '#f59e0b', weight: selected?.edge === i ? 6 : 3, dashArray: e.accessible ? undefined : '6 4' }}
                eventHandlers={{ click: (ev) => (ev.originalEvent.stopPropagation(), setSelected({ edge: i })) }}
              />
            );
          })}
          {nodesHere.map((n) => (
            <CircleMarker
              key={n.id}
              center={[n.y, n.x]}
              radius={selected?.node === n.id || pending === n.id ? 8 : 5}
              pathOptions={{ color: selected?.node === n.id || pending === n.id ? '#06b6d4' : COLOR[n.kind], fillOpacity: 1 }}
              eventHandlers={{ click: (ev) => (ev.originalEvent.stopPropagation(), clickNode(n)) }}
            >
              <Tooltip>
                {n.kind}
                {n.room ? ` ${n.room}` : ''}
                {n.refCode ? ` [${n.refCode}]` : ''}
              </Tooltip>
            </CircleMarker>
          ))}
        </FloorMap>
      )}

      {selNode && (
        <Card className="space-y-2 text-sm">
          <p className="font-mono">{selNode.id}</p>
          <label className="block">
            kind{' '}
            <select value={selNode.kind} onChange={(e) => update((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === selNode.id ? { ...n, kind: e.target.value as NodeKind } : n)) }))} className="rounded bg-cardHi px-2">
              {NODE_TOOLS.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={selNode.accessible} onChange={(e) => update((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === selNode.id ? { ...n, accessible: e.target.checked } : n)) }))} />
            accessible (step-free)
          </label>
          <label className="block">
            room code{' '}
            <input value={selNode.room ?? ''} onChange={(e) => update((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === selNode.id ? { ...n, room: e.target.value || null } : n)) }))} className="rounded bg-cardHi px-2 font-mono" />
          </label>
          <label className="block">
            ref code (QR / shaft){' '}
            <input value={selNode.refCode ?? ''} placeholder={`${block}-${floor}-W-STAIR`} onChange={(e) => update((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === selNode.id ? { ...n, refCode: e.target.value || null } : n)) }))} className="rounded bg-cardHi px-2 font-mono" />
          </label>
          <Button variant="secondary" onClick={() => (update((g) => ({ ...g, nodes: g.nodes.filter((n) => n.id !== selNode.id), edges: g.edges.filter((e) => e.from !== selNode.id && e.to !== selNode.id) })), setSelected(null))}>
            Delete node
          </Button>
        </Card>
      )}
      {selEdge && (
        <Card className="space-y-2 text-sm">
          <p className="font-mono">
            {selEdge.from} → {selEdge.to} · {selEdge.kind} · {selEdge.weightM} m
          </p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={selEdge.accessible} onChange={(e) => update((g) => ({ ...g, edges: g.edges.map((x, i) => (i === selected!.edge ? ({ ...x, accessible: e.target.checked } as NavEdge) : x)) }))} />
            accessible (step-free)
          </label>
          <Button variant="secondary" onClick={() => (update((g) => ({ ...g, edges: g.edges.filter((_, i) => i !== selected!.edge) })), setSelected(null))}>
            Delete line
          </Button>
        </Card>
      )}

      {check && (
        <Card className="text-sm" >
          <p role="status">
            Floor {floor}: {nodesHere.length} nodes. Rooms without a door: {check.noDoor.length ? check.noDoor.join(', ') : 'none'}. Unreachable doors:{' '}
            {check.unreachable.length ? check.unreachable.join(', ') : 'none'}.
          </p>
        </Card>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => update(linkFloors)}>Link floors</Button>
        <Button onClick={exportJson}>Export JSON</Button>
        <label className="flex min-h-touch cursor-pointer items-center rounded-2xl bg-card px-4 font-semibold">
          Import JSON
          <input type="file" accept="application/json" className="sr-only" onChange={(e) => void importJson(e.target.files?.[0])} />
        </label>
        <Button variant="ghost" onClick={() => server.data && setGraph(server.data)}>
          Reset to server graph
        </Button>
      </div>
    </Screen>
  );
}
