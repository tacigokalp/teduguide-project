/**
 * B-08: The floor-plan map (FR-06, Project.md §12 B9).
 * Leaflet with CRS.Simple: 1 map unit = 1 metre. Leaflet's LatLng is [y, x], and its y axis
 * points up, which matches our coordinates (origin bottom-left).
 */
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Circle, CircleMarker, ImageOverlay, MapContainer, Polyline, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import type { Floor, Location, Position, Route } from '../api/types';

const COLORS = { route: '#ef4444', routeOther: '#f59e0b', room: '#3b82f6', you: '#22c55e', dest: '#ef4444' };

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

const ll = (x: number, y: number): L.LatLngTuple => [y, x];

function FitBounds({ bounds }: { bounds: L.LatLngBoundsExpression }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(bounds, { padding: [8, 8] });
  }, [map, bounds]);
  return null;
}

function ClickHandler({ onClick }: { onClick?: (x: number, y: number) => void }) {
  useMapEvents({ click: (e) => onClick?.(e.latlng.lng, e.latlng.lat) });
  return null;
}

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
}: FloorMapProps) {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const bounds = useMemo<L.LatLngBoundsExpression>(() => floor.bounds, [floor.bounds]);
  const layers = useMemo(() => routeLayersByFloor(route), [route]);
  const line = layers.get(floor.floor);
  const youHere = position && position.floor === floor.floor;

  return (
    <div className={`relative overflow-hidden rounded-2xl bg-card ${className}`} data-testid="floor-map">
      <MapContainer
        crs={L.CRS.Simple}
        bounds={bounds}
        minZoom={1}
        maxZoom={6}
        zoomSnap={0.25}
        attributionControl={false}
        className="h-full w-full bg-[#f5f7fa]"
        aria-label={t('map.ariaLabel', { floor: floor.label })}
      >
        <FitBounds bounds={bounds} />
        <ClickHandler onClick={onMapClick} />
        <ImageOverlay url={floor.svgUrl} bounds={bounds} />
        {rooms
          .filter((r) => r.floor === floor.floor)
          .map((r) => (
            <CircleMarker
              key={r.locationId}
              center={ll(r.x, r.y)}
              radius={9}
              pathOptions={{ color: COLORS.room, weight: 2, fillOpacity: 0.15 }}
            >
              <Popup>
                <div className="space-y-1">
                  <p className="font-semibold">{r.code}</p>
                  <p>{tr ? r.nameTr ?? r.name : r.name}</p>
                  {onRoomSelect && (
                    <button type="button" className="rounded bg-redStrong px-3 py-1 font-semibold text-white" onClick={() => onRoomSelect(r)}>
                      {t('map.navigateHere')}
                    </button>
                  )}
                </div>
              </Popup>
            </CircleMarker>
          ))}
        {line && <Polyline positions={line.map(([x, y]) => ll(x, y))} pathOptions={{ color: COLORS.route, weight: 6, opacity: 0.9 }} />}
        {destination && destination.floor === floor.floor && (
          <CircleMarker center={ll(destination.x, destination.y)} radius={11} pathOptions={{ color: COLORS.dest, fillColor: COLORS.dest, fillOpacity: 0.9 }}>
            <Tooltip permanent direction="top">
              {destination.code}
            </Tooltip>
          </CircleMarker>
        )}
        {youHere && (
          <>
            {accuracyM ? <Circle center={ll(position.x, position.y)} radius={accuracyM} pathOptions={{ color: COLORS.you, weight: 1, fillOpacity: 0.12 }} /> : null}
            <CircleMarker center={ll(position.x, position.y)} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: COLORS.you, fillOpacity: 1 }}>
              <Tooltip>{t('map.you')}</Tooltip>
            </CircleMarker>
          </>
        )}
        {children}
      </MapContainer>
      {!floor.aligned && (
        <p className="pointer-events-none absolute bottom-2 left-2 z-[500] rounded bg-bg/80 px-2 py-1 text-xs text-text2">
          {t('map.notAligned')}
        </p>
      )}
    </div>
  );
}

export function FloorSwitcher({
  floors,
  current,
  highlight = [],
  onChange,
}: {
  floors: Floor[];
  current: number;
  highlight?: number[];
  onChange: (floor: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t('map.floors')} className="flex flex-wrap gap-2">
      {[...floors]
        .sort((a, b) => b.floor - a.floor)
        .map((f) => {
          const active = f.floor === current;
          const onRoute = highlight.includes(f.floor);
          return (
            <button
              key={f.floor}
              type="button"
              aria-pressed={active}
              aria-label={t('map.floorN', { floor: f.label })}
              onClick={() => onChange(f.floor)}
              className={`min-h-touch min-w-touch rounded-xl px-3 font-mono text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
                active ? 'bg-redStrong text-white' : onRoute ? 'bg-cardHi text-orange' : 'bg-card text-text2'
              }`}
            >
              {f.label}
              {onRoute && !active ? ' •' : ''}
            </button>
          );
        })}
    </div>
  );
}
