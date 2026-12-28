/**
 * B-08: The floor-plan map (FR-06, Project.md §12 B9), in the look of the 491 UI design (Ui.png):
 * dark plan, glowing blue route with a dashed centre line, a stairs/lift badge ("↑ 2 FL"), a green
 * YOU pin, the destination in orange, a "VIEWING" tag and a floor column on the right.
 *
 * Leaflet with CRS.Simple: 1 map unit = 1 metre. Leaflet's LatLng is [y, x], and its y axis
 * points up, which matches our coordinates (origin bottom-left).
 */
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';

const Map3D = lazy(() => import('./Map3D'));

/** WebGL check without importing three.js (the 3D view is a separate, lazily loaded chunk). */
function canUse3d() {
  try {
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Overlay controls inside the map must not pan the map or count as a map click. */
const stopMapEvents = (el: HTMLElement | null) => {
  if (el) {
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }
};
import { useTranslation } from 'react-i18next';
import { Circle, CircleMarker, ImageOverlay, MapContainer, Marker, Polyline, Popup, useMap, useMapEvents } from 'react-leaflet';
import type { Floor, Location, Position, Route } from '../api/types';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Icon } from '../components/Icon';
import { MAP_VIEWS, useOptionalSettings, type MapTheme } from '../state/settings';
import { SchematicMap } from './SchematicMap';
import { headingSupported, PLAN_UP_BEARING, requestHeadingPermission, useHeading } from '../services/heading';

export const COLORS = { route: '#60a5fa', routeGlow: '#3b82f6', room: '#93c5fd', you: '#22c55e', dest: '#f59e0b' };

/** Map styles the user can pick in Settings. Plan colours are in styles/index.css ([data-map-theme]). */
export const THEME_COLORS: Record<MapTheme, { route: string; glow: string; dash: string; room: string }> = {
  blueprint: { route: '#60a5fa', glow: '#3b82f6', dash: '#ffffff', room: '#93c5fd' },
  light: { route: '#dc2626', glow: '#ef4444', dash: '#ffffff', room: '#2563eb' },
  neon: { route: '#ff3d71', glow: '#ff3d71', dash: '#ffe1ea', room: '#a78bfa' },
  slate: { route: '#22c55e', glow: '#22c55e', dash: '#0b1a10', room: '#cbd5e1' },
};

/** Group the walking parts of a route by floor: one polyline per floor (UT-UI-004). */
export function routeLayersByFloor(route: Route | null | undefined): Map<number, [number, number][]> {
  const out = new Map<number, [number, number][]>();
  if (!route) return out;
  for (const s of route.steps) {
    const line = out.get(s.floor) ?? [];
    for (const p of s.polyline) {
      const last = line[line.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) line.push(p);
    }
    out.set(s.floor, line);
  }
  for (const [f, line] of out) if (line.length < 2) out.delete(f);
  return out;
}

/** Where the route changes floor on this floor: stairs/lift landing, direction and number of floors. */
export function floorChangesOn(route: Route | null | undefined, floor: number) {
  const out: { x: number; y: number; kind: 'stairs' | 'elevator'; delta: number }[] = [];
  if (!route) return out;
  route.steps.forEach((s, i) => {
    if ((s.type === 'stairs' || s.type === 'elevator') && s.floor === floor && s.polyline.length) {
      const to = route.steps.slice(i + 1).find((n) => n.floor !== floor)?.floor;
      if (to === undefined) return;
      const [x, y] = s.polyline[0];
      out.push({ x, y, kind: s.type, delta: to - floor });
    }
  });
  return out;
}

const ll = (x: number, y: number): L.LatLngTuple => [y, x];
/** Official room codes (D232, DB014, CB204) get a text label; the rest (WCs, technical rooms…) a dot. */
const OFFICIAL = /^[A-Z]{1,2}\d{3}$/;

/**
 * Fit the floor plan. The D block is ~4x wider than tall, so "fit the whole plan" makes it tiny on a
 * phone: zoom so the plan fills the HEIGHT (at most 1.5 levels closer than fitting it whole) and
 * centre on what matters (destination, you, or the route). The user can pan sideways.
 */
function FitBounds({ bounds, focus, fill }: { bounds: L.LatLngBoundsExpression; focus: L.LatLngTuple | null; fill: boolean }) {
  const map = useMap();
  const fx = focus?.[1];
  const fy = focus?.[0];
  useEffect(() => {
    const b = L.latLngBounds(bounds as L.LatLngBoundsLiteral);
    const contain = map.getBoundsZoom(b, false);
    const cover = map.getBoundsZoom(b, true);
    const zoom = Number.isFinite(cover) ? Math.min(cover, contain + (fill ? 1.8 : 1.5)) : contain;
    const centre = fx !== undefined && fy !== undefined ? L.latLng(fy, fx) : b.getCenter();
    map.setView(centre, Number.isFinite(zoom) ? zoom : map.getZoom(), { animate: false });
    map.panInsideBounds(b, { animate: false }); // no empty space next to the plan
    map.setMaxBounds(b.pad(0.15));
  }, [map, bounds, fx, fy, fill]);
  return null;
}

function ClickHandler({ onClick }: { onClick?: (x: number, y: number) => void }) {
  useMapEvents({ click: (e) => onClick?.(e.latlng.lng, e.latlng.lat) });
  return null;
}

/** "Locate" button: back to you (or the destination). */
function LocateButton({ target }: { target: L.LatLngTuple | null }) {
  const map = useMap();
  const { t } = useTranslation();
  if (!target) return null;
  return (
    <button
      type="button"
      aria-label={t('map.locate')}
      onClick={() => map.setView(target, Math.max(map.getZoom(), 2), { animate: true })}
      className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-line bg-bg/90 text-text backdrop-blur hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
    >
      <Icon name="target" size={17} />
    </button>
  );
}

const pill = (html: string, cls: string) =>
  L.divIcon({ className: 'tg-pin', html: `<span class="${cls}">${html}</span>`, iconSize: [0, 0], iconAnchor: [0, 0] });

export interface FloorMapProps {
  floor: Floor;
  rooms?: Location[];
  route?: Route | null;
  position?: Position | null;
  accuracyM?: number | null;
  destination?: Location | null;
  onRoomSelect?: (loc: Location) => void;
  onMapClick?: (x: number, y: number) => void;
  className?: string;
  children?: ReactNode;
  /** Floor column on the right of the map (prototype). Leave out to hide it. */
  floors?: Floor[];
  onFloorChange?: (floor: number) => void;
  block?: string;
  /** Zoom so the plan fills the whole map height (browse map). */
  fill?: boolean;
  /** Offer the 3D view (not where you tap the map to set your position). */
  allow3d?: boolean;
  /** Always the official plan (graph editor: its node layers are drawn on Leaflet). */
  plan?: boolean;
  /** Navigation: keep the map on you while you walk. */
  follow?: boolean;
  /** The room the user picked as the start, so the map and the route list name the same room. */
  startCode?: string | null;
}

export function FloorMap({
  floor,
  rooms = [],
  route,
  position,
  accuracyM,
  destination,
  onRoomSelect,
  onMapClick,
  className = 'h-80',
  children,
  floors,
  onFloorChange,
  block = 'D',
  fill = false,
  allow3d = true,
  plan = false,
  follow = false,
  startCode = null,
}: FloorMapProps) {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const [labels, setLabels] = useState(true);
  const settingsCtx = useOptionalSettings();
  const theme: MapTheme = settingsCtx?.settings.mapTheme ?? 'blueprint';
  const has3d = useMemo(() => allow3d && canUse3d(), [allow3d]);
  // In the app: the prototype's simple map (or 3D). The Leaflet plan is only used where there are no
  // settings (the map's own component tests) and by the graph editor.
  const wanted: 'simple' | '2d' | '3d' = plan ? '2d' : settingsCtx?.settings.mapView ?? '2d';
  const view = wanted === '3d' && !has3d ? 'simple' : wanted;
  const [compass, setCompass] = useState(false);
  const heading = useHeading(compass);
  const canCompass = useMemo(() => headingSupported(), []);
  const tc = THEME_COLORS[theme];
  const bounds = useMemo<L.LatLngBoundsExpression>(() => floor.bounds, [floor.bounds]);
  const layers = useMemo(() => routeLayersByFloor(route), [route]);
  const changes = useMemo(() => floorChangesOn(route, floor.floor), [route, floor.floor]);
  const line = layers.get(floor.floor);
  const youHere = position && position.floor === floor.floor;
  const destHere = destination && destination.floor === floor.floor;
  const focus: L.LatLngTuple | null = destHere
    ? ll(destination.x, destination.y)
    : youHere
      ? ll(position.x, position.y)
      : line
        ? ll(line[0][0], line[0][1])
        : null;
  const latlngs = line?.map(([x, y]) => ll(x, y));
  const floorName = floor.floor === 0 ? t('floors.ground') : t('floors.n', { n: floor.floor });

  return (
    <div data-map-theme={theme} className={`relative overflow-hidden rounded-[14px] border border-line bg-bg2 ${className}`} data-testid="floor-map">
      {view === 'simple' ? (
        <SchematicMap floor={floor} route={route} position={position} destination={destination} rooms={rooms} onRoomSelect={onRoomSelect} onMapClick={onMapClick} follow={follow} heading={heading} startCode={startCode} />
      ) : view === '3d' ? (
        <ErrorBoundary
          fallback={
            <SchematicMap floor={floor} route={route} position={position} destination={destination} rooms={rooms} onRoomSelect={onRoomSelect} onMapClick={onMapClick} follow={follow} heading={heading} startCode={startCode} />
          }
        >
          <Suspense fallback={<p className="flex h-full items-center justify-center font-mono text-xs text-text2">{t('common.loading')}</p>}>
            <Map3D floor={floor} route={route} position={position} destination={destination} rooms={rooms} onRoomSelect={onRoomSelect} />
          </Suspense>
        </ErrorBoundary>
      ) : (
      <MapContainer
        crs={L.CRS.Simple}
        bounds={bounds}
        minZoom={0}
        maxZoom={7}
        zoomSnap={0.25}
        zoomControl={false}
        maxBoundsViscosity={0.8}
        attributionControl={false}
        className="tg-map h-full w-full"
        aria-label={t('map.ariaLabel', { floor: floor.label })}
      >
        <FitBounds bounds={bounds} focus={focus} fill={fill} />
        <ClickHandler onClick={onMapClick} />
        <ImageOverlay url={floor.svgUrl} bounds={bounds} className="tg-plan" />

        {labels &&
          rooms
            .filter((r) => r.floor === floor.floor && r.locationId !== destination?.locationId)
            .map((r) => (
              <Marker
                key={r.locationId}
                position={ll(r.x, r.y)}
                icon={OFFICIAL.test(r.code) ? pill(r.code, 'tg-room') : pill('', 'tg-room-dot')}
                title={`${r.code} ${tr ? r.nameTr ?? r.name : r.name}`}
                keyboard
              >
                <Popup>
                  <div className="space-y-1">
                    <p className="font-mono font-semibold">{r.code}</p>
                    <p>{tr ? r.nameTr ?? r.name : r.name}</p>
                    {onRoomSelect && (
                      <button type="button" className="rounded bg-redStrong px-3 py-1 font-semibold text-white" onClick={() => onRoomSelect(r)}>
                        {t('map.navigateHere')}
                      </button>
                    )}
                  </div>
                </Popup>
              </Marker>
            ))}
        {/* invisible hit targets so a room can still be tapped when labels are hidden */}
        {!labels &&
          rooms
            .filter((r) => r.floor === floor.floor)
            .map((r) => (
              <CircleMarker key={r.locationId} center={ll(r.x, r.y)} radius={8} pathOptions={{ color: tc.room, weight: 1, fillOpacity: 0.15 }}>
                <Popup>
                  <p className="font-mono font-semibold">{r.code}</p>
                  {onRoomSelect && (
                    <button type="button" className="mt-1 rounded bg-redStrong px-3 py-1 font-semibold text-white" onClick={() => onRoomSelect(r)}>
                      {t('map.navigateHere')}
                    </button>
                  )}
                </Popup>
              </CircleMarker>
            ))}

        {latlngs && (
          <>
            <Polyline positions={latlngs} interactive={false} pathOptions={{ color: tc.glow, weight: 16, opacity: 0.2, lineCap: 'round', lineJoin: 'round' }} />
            <Polyline positions={latlngs} className="tg-route" pathOptions={{ color: tc.route, weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round' }} />
            <Polyline positions={latlngs} interactive={false} pathOptions={{ color: tc.dash, weight: 1.6, opacity: 0.9, dashArray: '4 7' }} />
          </>
        )}

        {changes.map((c, i) => (
          <Marker
            key={i}
            position={ll(c.x, c.y)}
            interactive={false}
            icon={pill(
              `<span class="tg-shaft">${c.kind === 'elevator' ? '⇅' : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h4v-4h4v-4h4V9h4V5h3"/></svg>'}</span><span class="tg-shaft-badge">${c.delta > 0 ? '↑' : '↓'} ${Math.abs(c.delta)} ${t('map.fl')}</span>`,
              'tg-shaft-wrap',
            )}
          />
        ))}

        {destHere && (
          <>
            <CircleMarker center={ll(destination.x, destination.y)} radius={16} interactive={false} pathOptions={{ stroke: false, fillColor: COLORS.dest, fillOpacity: 0.18 }} />
            <CircleMarker center={ll(destination.x, destination.y)} radius={7} pathOptions={{ color: '#fff', weight: 2, fillColor: COLORS.dest, fillOpacity: 1 }} />
            <Marker position={ll(destination.x, destination.y)} interactive={false} icon={pill(destination.code, 'tg-dest')} />
          </>
        )}

        {youHere && (
          <>
            {accuracyM ? <Circle center={ll(position.x, position.y)} radius={accuracyM} pathOptions={{ color: COLORS.you, weight: 1, fillOpacity: 0.12 }} /> : null}
            <CircleMarker center={ll(position.x, position.y)} radius={14} interactive={false} pathOptions={{ stroke: false, fillColor: COLORS.you, fillOpacity: 0.2 }} />
            <CircleMarker center={ll(position.x, position.y)} radius={7} pathOptions={{ color: '#fff', weight: 3, fillColor: COLORS.you, fillOpacity: 1 }} />
            <Marker position={ll(position.x, position.y)} interactive={false} icon={pill(t('map.youShort'), 'tg-you')} />
          </>
        )}
        {children}

        <div className="pointer-events-none absolute inset-0 z-[500]">
          <div ref={stopMapEvents} className="pointer-events-auto absolute bottom-2.5 right-2.5 flex flex-col gap-1.5">
            <LocateButton target={youHere ? ll(position.x, position.y) : destHere ? ll(destination.x, destination.y) : null} />
            {rooms.length > 0 && (
              <button
                type="button"
                aria-pressed={labels}
                aria-label={t('map.roomLabels')}
                onClick={() => setLabels((v) => !v)}
                className={`flex h-9 w-9 items-center justify-center rounded-[10px] border backdrop-blur focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
                  labels ? 'border-blue/50 bg-blue/20 text-[#93c5fd]' : 'border-line bg-bg/90 text-text'
                }`}
              >
                <Icon name="layers" size={17} />
              </button>
            )}
          </div>
          {!floor.aligned && (
            <p className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded bg-bg/85 px-2 py-1 text-[10.5px] text-text2">{t('map.notAligned')}</p>
          )}
        </div>
      </MapContainer>
      )}

      <div
        className={`pointer-events-none absolute z-[600] ${view === 'simple' ? 'left-3 top-2.5 rounded-[10px] bg-bg/85 px-2.5 py-1.5 backdrop-blur' : 'left-2.5 top-2.5 rounded-[10px] border border-line bg-bg/90 px-2.5 py-1.5 backdrop-blur'}`}
      >
        <p className={`font-bold uppercase tracking-[0.08em] text-text3 ${view === 'simple' ? 'text-[10px]' : 'text-[8.5px]'}`}>{t('map.viewing')}</p>
        <p className={`font-semibold text-text ${view === 'simple' ? 'text-[13px]' : 'text-[11.5px]'}`}>
          {t('common.block', { block })} · {floorName}
        </p>
      </div>

      {view === 'simple' && canCompass && position && (
        <button
          type="button"
          aria-pressed={compass}
          aria-label={t('map.compass')}
          onClick={async () => setCompass(!compass && (await requestHeadingPermission()))}
          className={`absolute bottom-14 right-2.5 z-[600] flex h-9 w-9 items-center justify-center rounded-[10px] border backdrop-blur focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
            compass ? 'border-green/50 bg-green/20 text-green' : 'border-line bg-bg/90 text-text'
          }`}
        >
          <Icon name="compass" size={17} />
        </button>
      )}

      {settingsCtx && has3d && !plan && (
        <div role="group" aria-label={t('map.viewLabel')} className="absolute bottom-2.5 left-2.5 z-[600] flex rounded-[10px] border border-line bg-bg/90 p-0.5 backdrop-blur">
          {MAP_VIEWS.filter((v) => v !== '3d' || has3d).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => settingsCtx.update({ mapView: v })}
              className={`h-8 min-w-[40px] rounded-lg px-2 text-[11px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
                view === v ? 'bg-text text-bg' : 'text-text2 hover:text-text'
              }`}
            >
              {t(`map.views.${v}`)}
            </button>
          ))}
        </div>
      )}

      {floors && onFloorChange && (
        <div className="absolute right-2.5 top-2.5 z-[600] flex flex-col items-center gap-1.5">
          {view !== '3d' && (
            <span aria-hidden="true" className="flex items-center gap-0.5 font-mono text-[11px] text-text3" title="North">
              N
              {/* the plans are not drawn north-up: "up" is ~46° (measured on campus, S-04) */}
              <span className="inline-block" style={{ transform: `rotate(${-PLAN_UP_BEARING}deg)` }}>
                ↑
              </span>
            </span>
          )}
          <FloorSwitcher
            floors={floors}
            current={floor.floor}
            highlight={route?.floorsInvolved ?? []}
            target={destination?.floor}
            onChange={onFloorChange}
            vertical
          />
        </div>
      )}
    </div>
  );
}

export function FloorSwitcher({
  floors,
  current,
  highlight = [],
  target,
  onChange,
  vertical = false,
}: {
  floors: Floor[];
  current: number;
  highlight?: number[];
  target?: number;
  onChange: (floor: number) => void;
  vertical?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('map.floors')}
      className={vertical ? 'flex flex-col gap-1' : 'flex gap-1.5'}
    >
      {[...floors]
        .sort((a, b) => b.floor - a.floor)
        .map((f) => {
          const active = f.floor === current;
          const isTarget = target === f.floor;
          const onRoute = highlight.includes(f.floor);
          const look = active
            ? 'bg-green text-black'
            : isTarget
              ? 'bg-orange text-black'
              : vertical
                ? `bg-white/5 backdrop-blur hover:bg-white/10 ${onRoute ? 'text-[#93c5fd]' : 'text-text3'}`
                : onRoute
                  ? 'bg-blue/25 text-[#93c5fd]'
                  : 'border border-line bg-card text-text2';
          return (
            <button
              key={f.floor}
              type="button"
              aria-pressed={active}
              aria-label={t('map.floorN', { floor: f.label })}
              onClick={() => onChange(f.floor)}
              className={`font-mono text-[12px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
                vertical ? 'h-7 w-7 rounded-md text-[11px]' : 'min-h-touch min-w-0 flex-1 rounded-xl'
              } ${look}`}
            >
              {vertical ? (f.floor < 0 ? `B${-f.floor}` : String(f.floor)) : f.label}
            </button>
          );
        })}
    </div>
  );
}
