/**
 * The floor map in the style of the 491 prototype (Prototype/app.jsx, DBlockFloorPlan):
 * room boxes with code and type, corridor band, dashed building outline, a blue stairs box,
 * the route as a green dashed line with a soft glow, the YOU pill, the destination room in orange.
 * The rooms are the REAL D-block rooms (boxes from the official plan's walls,
 * tools/extract_room_boxes.py); the corridors come from the walking graph.
 * Drag to move, pinch / wheel to zoom.
 */
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SettingsContext, type MapTheme } from '../state/settings';
import { useTranslation } from 'react-i18next';
import type { Floor, Location, Position, Route } from '../api/types';
import campus from '../data/campus.D.json';
import navD from '../data/nav.D.json';
import { Icon } from '../components/Icon';
import { PLAN_UP_BEARING } from '../services/heading';
import { floorChangesOn, routeLayersByFloor } from './FloorMap';

type Box = [number, number, number, number]; // x0, y0, x1, y1 metres
interface FloorShapes {
  rects: Box[];
  rooms: Record<string, Box>;
}

type Palette = {
  bg: string; roomFill: string; roomLine: string; roomCode: string; corridor: string; outline: string; text3: string;
  green: string; orange: string; blue: string; blueSoft: string; liftFill: string; liftText: string; stairsFill: string; stairsText: string;
};

/** Map colour themes (Settings -> Map theme). Text colours keep at least 4.5:1 contrast on their background. */
const THEMES: Record<MapTheme, Palette> = {
  blueprint: {
    bg: '#141820', roomFill: 'rgba(255,255,255,0.045)', roomLine: 'rgba(255,255,255,0.12)', roomCode: '#e2e8f0',
    corridor: 'rgba(255,255,255,0.045)', outline: 'rgba(255,255,255,0.1)', text3: '#8e97ac',
    green: '#22c55e', orange: '#f59e0b', blue: '#3b82f6', blueSoft: 'rgba(59,130,246,0.14)',
    liftFill: '#16233a', liftText: '#93c5fd', stairsFill: '#141a26', stairsText: '#8a94a8',
  },
  slate: {
    bg: '#1e2530', roomFill: 'rgba(148,163,184,0.10)', roomLine: 'rgba(148,163,184,0.35)', roomCode: '#f1f5f9',
    corridor: 'rgba(148,163,184,0.10)', outline: 'rgba(148,163,184,0.3)', text3: '#aab4c3',
    green: '#4ade80', orange: '#fbbf24', blue: '#60a5fa', blueSoft: 'rgba(96,165,250,0.16)',
    liftFill: '#243245', liftText: '#bfdbfe', stairsFill: '#262e3a', stairsText: '#cbd5e1',
  },
  light: {
    bg: '#eef1f6', roomFill: '#ffffff', roomLine: '#c3cad6', roomCode: '#1e293b',
    corridor: 'rgba(15,23,42,0.06)', outline: '#9aa4b5', text3: '#4b5563',
    green: '#15803d', orange: '#c2410c', blue: '#2563eb', blueSoft: 'rgba(37,99,235,0.12)',
    liftFill: '#dbeafe', liftText: '#1d4ed8', stairsFill: '#e5e7eb', stairsText: '#374151',
  },
  neon: {
    bg: '#05060a', roomFill: 'rgba(167,139,250,0.08)', roomLine: 'rgba(167,139,250,0.45)', roomCode: '#e9e3ff',
    corridor: 'rgba(167,139,250,0.08)', outline: 'rgba(167,139,250,0.35)', text3: '#b8a9f5',
    green: '#39ff88', orange: '#ffd43b', blue: '#ff3d71', blueSoft: 'rgba(255,61,113,0.16)',
    liftFill: '#2a0d18', liftText: '#ff9ab5', stairsFill: '#14101f', stairsText: '#c4b5fd',
  },
};

export interface SchematicMapProps {
  floor: Floor;
  route?: Route | null;
  position?: Position | null;
  destination?: Location | null;
  rooms?: Location[];
  onRoomSelect?: (loc: Location) => void;
  /** Tap on the map (metres), e.g. "I am here" on the position screen. */
  onMapClick?: (x: number, y: number) => void;
  /** Keep the map centred on you while you walk (navigation). */
  follow?: boolean;
  /** Compass heading (degrees from north) for the direction arrow, or null. */
  heading?: number | null;
  /** The room the user picked as the start; without it the room around the dot is used. */
  startCode?: string | null;
}

export function SchematicMap({ floor, route, position, destination, rooms = [], onRoomSelect, onMapClick, follow = false, heading = null, startCode: pickedStart = null }: SchematicMapProps) {
  const { t, i18n } = useTranslation();
  const C = THEMES[useContext(SettingsContext)?.settings.mapTheme ?? 'blueprint'] ?? THEMES.blueprint;
  const tr = i18n.language.startsWith('tr');
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 260 });
  const [shapes, setShapes] = useState<FloorShapes | null>(null);
  const [picked, setPicked] = useState<Location | null>(null);
  const url = floor.svgUrl.replace(/\.[a-z]+$/, '.walls.json');

  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<FloorShapes>) : Promise.reject(new Error(String(r.status)))))
      .then((s) => alive && setShapes({ rects: s.rects ?? [], rooms: s.rooms ?? {} }))
      .catch(() => alive && setShapes({ rects: [], rooms: {} }));
    return () => {
      alive = false;
    };
  }, [url]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth || 360, h: el.clientHeight || 260 });
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  const line = useMemo(() => routeLayersByFloor(route).get(floor.floor) ?? null, [route, floor.floor]);
  const changes = useMemo(() => floorChangesOn(route, floor.floor), [route, floor.floor]);
  const youHere = position && position.floor === floor.floor ? position : null;
  const destHere = destination && destination.floor === floor.floor ? destination : null;
  const destBox: Box | null = destHere ? shapes?.rooms[destHere.code] ?? [destHere.x - 2.5, destHere.y - 2, destHere.x + 2.5, destHere.y + 2] : null;

  // corridors: walking-graph edges between corridor points on this floor
  const corridors = useMemo(() => {
    const nodes = new Map(navD.nodes.map((n) => [n.id, n]));
    const out: [number, number, number, number][] = [];
    for (const e of navD.edges) {
      const a = nodes.get(e.from);
      const b = nodes.get(e.to);
      if (!a || !b || a.floor !== floor.floor || b.floor !== floor.floor || e.kind !== 'walk') continue;
      if ((a.kind === 'corridor' || a.kind === 'junction') && (b.kind === 'corridor' || b.kind === 'junction')) out.push([a.x, a.y, b.x, b.y]);
    }
    return out;
  }, [floor.floor]);

  const shafts = useMemo(
    () => navD.nodes.filter((n) => n.floor === floor.floor && (n.kind === 'elevator' || n.kind === 'stairs')),
    [floor.floor],
  );

  // what to show first: the route on this floor + destination + you, with some room around it
  const initial = useMemo(() => {
    const pts: [number, number][] = [];
    line?.forEach((p) => pts.push(p));
    if (destBox) pts.push([destBox[0], destBox[1]], [destBox[2], destBox[3]]);
    if (youHere) pts.push([youHere.x, youHere.y]);
    const [[yMin, xMin], [yMax, xMax]] = floor.bounds;
    if (!pts.length) return { cx: (xMin + xMax) / 2, cy: (yMin + yMax) / 2, span: Math.min(xMax - xMin, 42) };
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = (Math.max(...ys) - Math.min(...ys)) * (size.w / Math.max(size.h, 1));
    const span = Math.min(Math.max(spanX * 1.25 + 14, spanY * 1.25 + 14, 52), xMax - xMin + 10);
    return { cx: (Math.min(...xs) + Math.max(...xs)) / 2 + span * 0.04, cy: (Math.min(...ys) + Math.max(...ys)) / 2, span };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floor.floor, line?.length, destBox?.join(), size.w, size.h]);

  const [view, setView] = useState(initial);
  const [following, setFollowing] = useState(true);
  useEffect(() => setView(initial), [initial]);
  // follow-me: while navigating, the map moves with you until you drag it away
  useEffect(() => {
    if (follow && following && youHere) setView((v) => ({ ...v, cx: youHere.x, cy: youHere.y }));
  }, [follow, following, youHere?.x, youHere?.y]); // eslint-disable-line react-hooks/exhaustive-deps

  const k = size.w / view.span; // px per metre
  const X = (x: number) => (x - view.cx) * k + size.w / 2;
  const Y = (y: number) => (view.cy - y) * k + size.h / 2;

  // drag to move, wheel / pinch to zoom
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const tap = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : null;
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (tap.current && Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 6) tap.current.moved = true;
    if (pointers.current.size === 1) {
      if (tap.current?.moved) setFollowing(false);
      setView((v) => ({ ...v, cx: v.cx - (e.clientX - prev.x) / k, cy: v.cy + (e.clientY - prev.y) / k }));
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current) setView((v) => ({ ...v, span: Math.min(140, Math.max(10, (v.span * pinch.current) / d)) }));
      pinch.current = d;
    }
  };
  const onUp = (e: React.PointerEvent) => {
    if (onMapClick && tap.current && !tap.current.moved && pointers.current.size === 1) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      onMapClick(view.cx + (e.clientX - r.left - size.w / 2) / k, view.cy - (e.clientY - r.top - size.h / 2) / k);
    }
    tap.current = null;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = 0;
  };
  const onWheel = (e: React.WheelEvent) => setView((v) => ({ ...v, span: Math.min(140, Math.max(10, v.span * (1 + Math.sign(e.deltaY) * 0.12))) }));

  // every room of the floor (the map screen passes them; elsewhere they come from the app's data)
  const roomList = useMemo<Location[]>(() => {
    const given = rooms.filter((r) => r.floor === floor.floor);
    if (given.length) return given;
    return campus.locations
      .filter((l) => l.floor === floor.floor)
      .map((l) => ({ locationId: l.locationId, code: l.code, name: l.name, nameTr: l.nameTr, type: l.type as Location['type'], building: l.building, floor: l.floor, x: l.x, y: l.y, accessible: l.accessible }));
  }, [rooms, floor.floor]);
  const roomBox = (r: Location): Box => shapes?.rooms[r.code] ?? [r.x - 2.2, r.y - 1.6, r.x + 2.2, r.y + 1.6];
  const outline = useMemo(() => {
    const boxes = Object.values(shapes?.rooms ?? {});
    if (!boxes.length) return null;
    return [Math.min(...boxes.map((b) => b[0])) - 1.5, Math.min(...boxes.map((b) => b[1])) - 1.5, Math.max(...boxes.map((b) => b[2])) + 1.5, Math.max(...boxes.map((b) => b[3])) + 1.5] as Box;
  }, [shapes]);
  const startCode = useMemo(() => {
    // only before the walk starts: while navigating the dot moves away from the start room
    if (follow || !youHere || !line) return null;
    if (pickedStart) return pickedStart;
    if (!shapes) return null;
    const inside = Object.entries(shapes.rooms).find(([, b]) => youHere.x >= b[0] - 1 && youHere.x <= b[2] + 1 && youHere.y >= b[1] - 1 && youHere.y <= b[3] + 1);
    return inside?.[0] ?? null;
  }, [follow, youHere, line, shapes, pickedStart]);
  const path = line ? line.map(([x, y], i) => `${i ? 'L' : 'M'} ${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join(' ') : '';

  return (
    <div
      ref={box}
      className="relative h-full w-full touch-none select-none overflow-hidden"
      style={{ background: C.bg }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={onWheel}
    >
      <svg width={size.w} height={size.h} className="absolute inset-0" aria-hidden="true">
        {outline && (
          <rect x={X(outline[0])} y={Y(outline[3])} width={(outline[2] - outline[0]) * k} height={(outline[3] - outline[1]) * k} rx={3} fill="none" stroke={C.outline} strokeWidth={1} strokeDasharray="4 4" />
        )}
        <g opacity={0.05}>
          {corridors.map(([x1, y1, x2, y2], i) => (
            <line key={i} x1={X(x1)} y1={Y(y1)} x2={X(x2)} y2={Y(y2)} stroke="#fff" strokeWidth={Math.max(2.6 * k, 6)} strokeLinecap="round" />
          ))}
        </g>
        {roomList.map((r) => {
          const b = roomBox(r);
          const w = (b[2] - b[0]) * k;
          const h = (b[3] - b[1]) * k;
          const isDest = destHere?.locationId === r.locationId;
          if (isDest) return null;
          const name = t(`types.${r.type}`, { defaultValue: r.type });
          return (
            <g key={r.locationId}>
              <rect x={X(b[0])} y={Y(b[3])} width={w} height={h} rx={3} fill={C.roomFill} stroke={C.roomLine} strokeWidth={0.9} />
              {w > 22 && h > 13 && (
                <text x={X(b[0]) + w / 2} y={Y(b[3]) + h / 2 + (w > 34 && h > 26 ? -3 : 3.5)} textAnchor="middle" fill={C.roomCode} fontFamily="JetBrains Mono, monospace" fontSize={Math.min(13, Math.max(8.5, w / 5.5))} fontWeight={700}>
                  {r.code}
                </text>
              )}
              {w > 34 && h > 26 && (
                <text x={X(b[0]) + w / 2} y={Y(b[3]) + h / 2 + 11} textAnchor="middle" fill={C.text3} opacity={0.9} fontFamily="Inter, sans-serif" fontSize={Math.min(10.5, Math.max(7.5, w / 7.5))}>
                  {name}
                </text>
              )}
            </g>
          );
        })}
        {destBox && destHere && (
          <g>
            <rect x={X(destBox[0])} y={Y(destBox[3])} width={(destBox[2] - destBox[0]) * k} height={(destBox[3] - destBox[1]) * k} rx={4} fill="rgba(245,158,11,0.22)" stroke={C.orange} strokeWidth={1.6} />
            <text x={X((destBox[0] + destBox[2]) / 2)} y={Y(destBox[3]) + Math.min(18, ((destBox[3] - destBox[1]) * k) / 2)} textAnchor="middle" fill={C.orange} fontFamily="JetBrains Mono, monospace" fontSize={13} fontWeight={700}>
              {destHere.code}
            </text>
            <text x={X((destBox[0] + destBox[2]) / 2)} y={Y(destBox[3]) + Math.min(18, ((destBox[3] - destBox[1]) * k) / 2) + 14} textAnchor="middle" fill={C.orange} opacity={0.75} fontFamily="Inter, sans-serif" fontSize={10}>
              {t(`types.${destHere.type}`, { defaultValue: destHere.type })}
            </text>
          </g>
        )}
        {shafts.map((n) => (
          <g key={n.id} aria-label={n.kind === 'elevator' ? t('navigate.tl.lift') : t('navigate.tl.stairs')} role="img">
            <rect
              x={X(n.x) - 11}
              y={Y(n.y) - 10}
              width={22}
              height={20}
              rx={4}
              fill={n.kind === 'elevator' ? C.liftFill : C.stairsFill}
              stroke={n.kind === 'elevator' ? C.blue : C.roomLine}
              strokeWidth={1.1}
            />
            <text x={X(n.x)} y={Y(n.y) + 4} textAnchor="middle" fill={n.kind === 'elevator' ? C.liftText : C.stairsText} fontSize={11} fontWeight={700}>
              {n.kind === 'elevator' ? '⇅' : '≡'}
            </text>
          </g>
        ))}
        {line && (
          <>
            <path d={path} fill="none" stroke={C.green} strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" opacity={0.12} />
            <path className="tg-route" d={path} fill="none" stroke={C.green} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 5" opacity={0.9} />
          </>
        )}
        {changes.map((c, i) => (
          <g key={i}>
            <rect x={X(c.x) - 15} y={Y(c.y) - 13} width={30} height={26} rx={5} fill={C.liftFill} stroke={C.blue} strokeWidth={1.4} />
            <text x={X(c.x)} y={Y(c.y) + 5} textAnchor="middle" fill={C.liftText} fontFamily="JetBrains Mono, monospace" fontSize={14} fontWeight={700}>
              {c.kind === 'elevator' ? '⇅' : c.delta > 0 ? '↑' : '↓'}
            </text>
          </g>
        ))}
        {youHere && heading !== null && (
          <g transform={`translate(${X(youHere.x)} ${Y(youHere.y)}) rotate(${heading - PLAN_UP_BEARING})`}>
            <defs>
              <radialGradient id="tg-cone" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="scale(46)">
                <stop offset="0" stopColor={C.green} stopOpacity={0.55} />
                <stop offset="1" stopColor={C.green} stopOpacity={0} />
              </radialGradient>
            </defs>
            <path d="M 0 0 L -19 -42 A 46 46 0 0 1 19 -42 Z" fill="url(#tg-cone)" />
          </g>
        )}
        {youHere && (
          <g>
            <circle cx={X(youHere.x)} cy={Y(youHere.y)} r={22} fill={C.green} opacity={0.14} />
            <circle cx={X(youHere.x)} cy={Y(youHere.y)} r={9} fill={C.green} />
          </g>
        )}
      </svg>

      {youHere && (
        <div className="pointer-events-none absolute" style={{ left: X(youHere.x), top: Y(youHere.y) + 14 }}>
          <span className="block -translate-x-1/2 rounded-[9px] bg-green px-2.5 py-1 font-mono text-[12px] font-bold text-black shadow-[0_4px_14px_rgba(34,197,94,0.45)]">{t('map.youShort')}</span>
          {startCode && <span className="mt-1 block -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-text3">{t('map.startLabel', { code: startCode })}</span>}
        </div>
      )}
      {changes.map((c, i) => (
        <span key={i} className="pointer-events-none absolute whitespace-nowrap rounded-full bg-[#60a5fa] px-2 py-0.5 font-mono text-[10px] font-bold text-bg" style={{ left: X(c.x) - 22, top: Y(c.y) + 17 }}>
          {c.delta > 0 ? '↑' : '↓'} {Math.abs(c.delta)} {t('map.fl')}
        </span>
      ))}

      {follow && youHere && !following && (
        <button
          type="button"
          onClick={() => {
            setFollowing(true);
            setView((v) => ({ ...v, cx: youHere.x, cy: youHere.y }));
          }}
          className="absolute bottom-14 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-text px-3.5 py-2 text-[12px] font-bold text-bg shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
        >
          <Icon name="target" size={14} /> {t('map.recentre')}
        </button>
      )}

      <div
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1 rounded-[10px] border border-line bg-bg/90 p-0.5 backdrop-blur"
      >
        <button
          type="button"
          aria-label={t('map.zoomIn')}
          onClick={() => setView((v) => ({ ...v, span: Math.max(10, v.span * 0.78) }))}
          className="flex h-8 w-8 items-center justify-center rounded-lg font-mono text-[15px] font-bold text-text hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
        >
          +
        </button>
        <button
          type="button"
          aria-label={t('map.zoomOut')}
          onClick={() => setView((v) => ({ ...v, span: Math.min(140, v.span * 1.28) }))}
          className="flex h-8 w-8 items-center justify-center rounded-lg font-mono text-[15px] font-bold text-text hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
        >
          −
        </button>
        <button
          type="button"
          aria-label={t('map.resetView')}
          onClick={() => {
            setFollowing(true);
            setView(initial);
          }}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-text hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
        >
          <Icon name="target" size={14} />
        </button>
      </div>

      {onRoomSelect &&
        roomList.map((r) => {
          const b = roomBox(r);
          // keep tap areas inside the map and out from under the floor column (right) and switches (bottom)
          const left = Math.max(X(b[0]), 0);
          const right = Math.min(X(b[2]), size.w - 56);
          const top = Math.max(Y(b[3]), 0);
          const bottom = Math.min(Y(b[1]), size.h - 52);
          const w = right - left;
          const h = bottom - top;
          // Only rooms drawn at least 24 x 24 px can be tapped on the map (WCAG 2.5.8); smaller ones
          // become tappable when you zoom in, and every room is in the "On this floor" list.
          if (w < 24 || h < 24) return null;
          return (
            <button
              key={r.locationId}
              type="button"
              aria-label={`${r.code} ${tr ? r.nameTr ?? r.name : r.name}`}
              onClick={() => setPicked(r)}
              className="absolute rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
              style={{ left, top, width: w, height: h }}
            />
          );
        })}
      {picked && onRoomSelect && (
        <div className="absolute bottom-3 left-1/2 z-10 w-56 -translate-x-1/2 rounded-xl border border-lineHi bg-bg/95 p-3 shadow-xl backdrop-blur">
          <p className="font-mono text-xs font-semibold text-red">{picked.code}</p>
          <p className="text-[13px] font-semibold text-text">{tr ? picked.nameTr ?? picked.name : picked.name}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => onRoomSelect(picked)} className="flex-1 rounded-lg bg-redStrong px-2 py-1.5 text-[12px] font-semibold text-white">
              {t('map.navigateHere')}
            </button>
            <button type="button" onClick={() => setPicked(null)} className="rounded-lg border border-line px-2 py-1.5 text-[12px] text-text2">
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
