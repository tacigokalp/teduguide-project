/**
 * 3D view of one floor (B-08 extra, idea: "3D web3 virtual tower" on Behance).
 * The walls are the REAL walls of the official plan (tools/extract_walls.py -> <floor>.walls.json),
 * extruded upwards and shown from above at an angle. On top: the route as a glowing tube with a
 * light running along it, a YOU marker, the destination and round icon pins for facilities.
 * Drag = turn, pinch / wheel = zoom. Plan metres: x right, y up  ->  three: X = x, Z = -y, Y = height.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Floor, Location, Position, Route } from '../api/types';
import { Icon, type IconName } from '../components/Icon';
import { floorChangesOn, routeLayersByFloor } from './FloorMap';
import { PIN } from './pins';

const WALL_H = 2.4;
const ROUTE_Y = 0.25;

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

interface Walls {
  rects: [number, number, number, number][];
}

type Pin = { key: string; x: number; y: number; kind: 'you' | 'dest' | 'shaft' | 'room'; label: string; color?: string; icon?: IconName; loc?: Location };

export interface Map3DProps {
  floor: Floor;
  route?: Route | null;
  position?: Position | null;
  destination?: Location | null;
  rooms?: Location[];
  onRoomSelect?: (loc: Location) => void;
  className?: string;
}

export default function Map3D({ floor, route, position, destination, rooms = [], onRoomSelect }: Map3DProps) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const pinLayer = useRef<HTMLDivElement>(null);
  const [walls, setWalls] = useState<Walls | null>(null);
  const [failed, setFailed] = useState(false);
  const [openPin, setOpenPin] = useState<string | null>(null);
  const wallsUrl = floor.svgUrl.replace(/\.[a-z]+$/, '.walls.json');

  useEffect(() => {
    let alive = true;
    setWalls(null);
    fetch(wallsUrl)
      .then((r) => (r.ok ? (r.json() as Promise<Walls>) : Promise.reject(new Error(String(r.status)))))
      .then((w) => alive && setWalls(w))
      .catch(() => alive && setWalls({ rects: [] }));
    return () => {
      alive = false;
    };
  }, [wallsUrl]);

  const line = useMemo(() => routeLayersByFloor(route).get(floor.floor) ?? null, [route, floor.floor]);
  const changes = useMemo(() => floorChangesOn(route, floor.floor), [route, floor.floor]);

  const pins = useMemo<Pin[]>(() => {
    const out: Pin[] = [];
    for (const r of rooms) {
      const p = PIN[r.type];
      if (r.floor === floor.floor && p && r.locationId !== destination?.locationId) out.push({ key: `r${r.locationId}`, x: r.x, y: r.y, kind: 'room', label: r.code, color: p.color, icon: p.icon, loc: r });
    }
    changes.forEach((c, i) => out.push({ key: `s${i}`, x: c.x, y: c.y, kind: 'shaft', label: `${c.delta > 0 ? '↑' : '↓'} ${Math.abs(c.delta)} ${t('map.fl')}`, icon: c.kind === 'elevator' ? 'elev' : 'stairs' }));
    if (destination && destination.floor === floor.floor) out.push({ key: 'dest', x: destination.x, y: destination.y, kind: 'dest', label: destination.code, icon: 'flag' });
    if (position && position.floor === floor.floor) out.push({ key: 'you', x: position.x, y: position.y, kind: 'you', label: t('map.youShort') });
    return out;
  }, [rooms, changes, destination, position, floor.floor, t]);

  // Rebuild the scene only when something visible changes (objects are re-created on every render upstream).
  const destKey = destination && destination.floor === floor.floor ? `${destination.x},${destination.y}` : '';
  const posKey = position && position.floor === floor.floor ? `${position.x.toFixed(1)},${position.y.toFixed(1)}` : '';
  const lineKey = line ? line.map((p) => p.join(',')).join(';') : '';
  const boundsKey = floor.bounds.flat().join(',');

  useEffect(() => {
    const el = host.current;
    if (!el || !walls) return;
    if (!webglAvailable()) {
      setFailed(true);
      return;
    }
    const [[yMin, xMin], [yMax, xMax]] = floor.bounds;
    const W = xMax - xMin;
    const H = yMax - yMin;
    const cx = (xMin + xMax) / 2;
    const cy = (yMin + yMax) / 2;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.setAttribute('aria-hidden', 'true');

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x0b1220, 140, 260);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500);

    scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x0b1220, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(cx - 30, 60, -cy + 40);
    sun.target.position.set(cx, 0, -cy);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -W / 1.6, right: W / 1.6, top: W / 1.6, bottom: -W / 1.6, near: 1, far: 200 });
    sun.shadow.bias = -0.0008;
    scene.add(sun, sun.target);

    // floor slab
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(W + 2, 0.4, H + 2),
      new THREE.MeshStandardMaterial({ color: 0x1c2638, roughness: 0.95 }),
    );
    slab.position.set(cx, -0.2, -cy);
    slab.receiveShadow = true;
    scene.add(slab);
    const grid = new THREE.GridHelper(Math.max(W, H) + 2, Math.round((Math.max(W, H) + 2) / 2), 0x2a3a55, 0x212d42);
    grid.position.set(cx, 0.01, -cy);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.35;
    scene.add(grid);

    // walls: one merged mesh; light tops, dark sides (vertex colours)
    const parts: THREE.BufferGeometry[] = [];
    for (const [x0, y0, x1, y1] of walls.rects) {
      const g = new THREE.BoxGeometry(Math.max(x1 - x0, 0.05), WALL_H, Math.max(y1 - y0, 0.05)).toNonIndexed();
      g.translate((x0 + x1) / 2, WALL_H / 2, -(y0 + y1) / 2);
      parts.push(g);
    }
    let wallMesh: THREE.Mesh | null = null;
    if (parts.length) {
      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      const n = merged.getAttribute('normal');
      const colors = new Float32Array(n.count * 3);
      const top = new THREE.Color(0xdbe7f7);
      const side = new THREE.Color(0x3a4a63);
      for (let i = 0; i < n.count; i++) (n.getY(i) > 0.5 ? top : side).toArray(colors, i * 3);
      merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      wallMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 }));
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      scene.add(wallMesh);
    }

    // route: glowing tube + soft halo + a light that runs along it
    let runner: THREE.Mesh | null = null;
    let curve: THREE.Curve<THREE.Vector3> | null = null;
    const disposables: { dispose: () => void }[] = [];
    if (line && line.length > 1) {
      // straight pieces between the graph points (a Catmull-Rom with tension 0 = straight segments)
      const pts: THREE.Vector3[] = [];
      for (const [x, y] of line) {
        const v = new THREE.Vector3(x, ROUTE_Y, -y);
        if (!pts.length || pts[pts.length - 1].distanceTo(v) > 0.05) pts.push(v);
      }
      if (pts.length < 2) pts.push(pts[0].clone().add(new THREE.Vector3(0.1, 0, 0)));
      curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0);
      const segs = Math.max(32, Math.round(curve.getLength() * 4));
      const core = new THREE.TubeGeometry(curve, segs, 0.16, 8, false);
      const halo = new THREE.TubeGeometry(curve, segs, 0.55, 10, false);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
      const haloMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
      scene.add(new THREE.Mesh(core, coreMat), new THREE.Mesh(halo, haloMat));
      runner = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), new THREE.MeshBasicMaterial({ color: 0xeafff0 }));
      scene.add(runner);
      disposables.push(core, halo, coreMat, haloMat, runner.geometry, runner.material as THREE.Material);
    }

    // destination / you: glowing discs on the floor
    const discs: THREE.Mesh[] = [];
    const disc = (x: number, y: number, color: number) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1.1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.03, -y);
      scene.add(m);
      discs.push(m);
      disposables.push(m.geometry, m.material as THREE.Material);
    };
    // light beacons standing up from the destination and the stairs/lift
    const beacon = (x: number, y: number, color: number) => {
      const g = new THREE.CylinderGeometry(0.45, 0.9, 6, 24, 1, true);
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, 3, -y);
      scene.add(mesh);
      disposables.push(g, m);
    };
    if (destination && destination.floor === floor.floor) {
      disc(destination.x, destination.y, 0xf59e0b);
      beacon(destination.x, destination.y, 0xf59e0b);
    }
    for (const c of changes) beacon(c.x, c.y, 0x60a5fa);
    if (position && position.floor === floor.floor) disc(position.x, position.y, 0x22c55e);

    // camera: orbit around a focus point
    const focus = destination && destination.floor === floor.floor ? destination : position && position.floor === floor.floor ? position : { x: cx, y: cy };
    const target = new THREE.Vector3(focus.x, 0, -focus.y);
    let azimuth = -0.62; // radians around the vertical axis
    let elevation = 0.86; // radians above the floor
    let span = Math.min(W, 52); // metres visible across
    const place = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      const half = span / 2;
      camera.left = -half;
      camera.right = half;
      camera.top = (half * h) / w;
      camera.bottom = (-half * h) / w;
      camera.updateProjectionMatrix();
      const d = 120;
      camera.position.set(
        target.x + d * Math.cos(elevation) * Math.sin(azimuth),
        d * Math.sin(elevation),
        target.z + d * Math.cos(elevation) * Math.cos(azimuth),
      );
      camera.lookAt(target);
    };
    const resize = () => {
      renderer.setSize(el.clientWidth || 1, el.clientHeight || 1, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      place();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    // drag = turn / tilt, wheel + pinch = zoom
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        azimuth -= (e.clientX - prev.x) * 0.008;
        elevation = Math.min(1.45, Math.max(0.35, elevation + (e.clientY - prev.y) * 0.006));
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dd = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) span = Math.min(W * 1.3, Math.max(8, (span * pinch) / dd));
        pinch = dd;
      }
      place();
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      span = Math.min(W * 1.3, Math.max(8, span * (1 + Math.sign(e.deltaY) * 0.12)));
      place();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });

    // pins follow their 3D spot on screen
    const pinEls = () => [...(pinLayer.current?.querySelectorAll<HTMLElement>('[data-x]') ?? [])];
    const v = new THREE.Vector3();
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const s = Math.max(0, now - t0) / 1000; // the first frame's timestamp can be slightly before t0
      if (runner && curve) {
        const p = reduce ? 1 : Math.min(1, Math.max(0, (s * 0.18) % 1));
        runner.position.copy(curve.getPointAt(p));
      }
      discs.forEach((d, i) => {
        const k = reduce ? 1 : 1 + 0.25 * Math.sin(s * 3 + i);
        d.scale.set(k, k, k);
      });
      renderer.render(scene, camera);
      const w = el.clientWidth;
      const h = el.clientHeight;
      for (const p of pinEls()) {
        v.set(Number(p.dataset.x), Number(p.dataset.h ?? WALL_H + 0.6), -Number(p.dataset.y)).project(camera);
        p.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
        p.style.visibility = Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1 ? 'hidden' : 'visible';
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      disposables.forEach((d) => d.dispose());
      wallMesh?.geometry.dispose();
      (wallMesh?.material as THREE.Material | undefined)?.dispose();
      slab.geometry.dispose();
      (slab.material as THREE.Material).dispose();
      grid.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walls, boundsKey, lineKey, destKey, posKey, changes.length]);

  if (failed) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-text2" role="status">
        {t('map.no3d')}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full touch-none select-none bg-[radial-gradient(ellipse_at_30%_20%,#1d3150_0%,#0b1220_70%)]">
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {!walls && <p className="absolute inset-0 flex items-center justify-center font-mono text-xs text-text2">{t('common.loading')}</p>}
      <div ref={pinLayer} className="pointer-events-none absolute inset-0">
        {pins.map((p) => (
          <div key={p.key} data-x={p.x} data-y={p.y} data-h={p.kind === 'room' ? WALL_H + 0.8 : WALL_H + 1.2} className="absolute left-0 top-0" style={{ visibility: 'hidden' }}>
            {p.kind === 'room' ? (
              <button
                type="button"
                aria-label={`${p.label} ${p.loc?.name ?? ''}`}
                onClick={() => setOpenPin(openPin === p.key ? null : p.key)}
                className="pointer-events-auto -translate-x-1/2 -translate-y-full"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white/80 text-white shadow-[0_6px_16px_rgba(0,0,0,0.45)]" style={{ background: p.color }}>
                  {p.icon && <Icon name={p.icon} size={15} strokeWidth={2.2} />}
                </span>
                <span className="mx-auto block h-2 w-0.5 bg-white/70" />
              </button>
            ) : p.kind === 'shaft' ? (
              <span className="flex -translate-x-1/2 -translate-y-full items-center gap-1.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-[9px] border-2 border-white bg-gradient-to-br from-[#60a5fa] to-[#3b82f6] text-white shadow-[0_6px_16px_rgba(59,130,246,0.5)]">
                  {p.icon && <Icon name={p.icon} size={16} strokeWidth={2.4} />}
                </span>
                <span className="rounded-full bg-[#60a5fa] px-2 py-0.5 font-mono text-[10px] font-bold text-bg">{p.label}</span>
              </span>
            ) : (
              <span
                className={`block -translate-x-1/2 -translate-y-full rounded-lg px-2 py-0.5 font-mono text-[10.5px] font-bold text-bg ${
                  p.kind === 'you' ? 'bg-[#4ade80] shadow-[0_4px_14px_rgba(34,197,94,0.5)]' : 'bg-orange shadow-[0_4px_14px_rgba(245,158,11,0.5)]'
                }`}
              >
                {p.label}
              </span>
            )}
            {openPin === p.key && p.loc && (
              <div className="pointer-events-auto absolute left-0 top-2 z-10 w-44 -translate-x-1/2 rounded-xl border border-lineHi bg-card p-2.5 text-left shadow-xl">
                <p className="font-mono text-xs font-semibold text-red">{p.loc.code}</p>
                <p className="text-[12.5px] font-semibold text-text">{p.loc.name}</p>
                {onRoomSelect && (
                  <button type="button" onClick={() => onRoomSelect(p.loc!)} className="mt-2 w-full rounded-lg bg-redStrong px-2 py-1.5 text-[12px] font-semibold text-white">
                    {t('map.navigateHere')}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
