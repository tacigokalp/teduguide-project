/**
 * Navigation screen (B-12 + B-14): route preview -> step by step -> Arrived.
 * Speaks each new step in voice mode, vibrates on turns, follows the floor of the current step.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import type { Route, RouteStep } from "../../api/types";
import { Icon, type IconName } from "../../components/Icon";
import {
  Button,
  Card,
  ErrorBox,
  floorLabel,
  focus,
  IconTile,
  Screen,
  Spinner,
  TypeBadge,
  useFloorName,
} from "../../components/ui";
import { useAsync } from "../../lib/useAsync";
import { FloorMap } from "../../map/FloorMap";
import { speak, vibrate } from "../../services/speech";
import { useOnline } from "../../services/offline";
import { useNavigation } from "../../state/NavigationProvider";
import { useSettings } from "../../state/settings";
import { byCode, LOCATIONS } from "../../lib/places";
import campus from "../../data/campus.D.json";

const ICON: Record<RouteStep["type"], IconName> = {
  walk: "up",
  turn: "turn-r",
  stairs: "stairs",
  elevator: "elev",
  arrive: "flag",
};

function stepIcon(s: RouteStep): IconName {
  if (s.type === "turn")
    return s.turn === "left" ? "turn-l" : s.turn === "right" ? "turn-r" : "up";
  return ICON[s.type];
}

export function NavigateScreen({ block = "D" }: { block?: string }) {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith("tr");
  const nav = useNavigation();
  const { state, destination } = nav;
  const { settings, update } = useSettings();
  const navigate = useNavigate();
  const online = useOnline();
  const floors = useAsync(() => api.floors(block), [block]);
  const route = state.route;
  const step = route?.steps[state.stepIndex];
  const [viewFloor, setViewFloor] = useState<number | null>(null);
  const shownFloor =
    viewFloor ??
    step?.floor ??
    nav.position?.floor ??
    route?.floorsInvolved[0] ??
    0;
  const current = floors.data?.find((f) => f.floor === shownFloor);
  const spoken = useRef<string>("");
  const switchedAccess = useRef(false);
  const text = (s: RouteStep) => (tr ? s.textTr : s.text);
  const floorName = useFloorName();

  // follow the active step's floor automatically
  useEffect(() => setViewFloor(null), [state.stepIndex, state.status]);

  useEffect(() => {
    if (switchedAccess.current && destination) {
      switchedAccess.current = false;
      void nav.goTo(destination);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.stepFree]);

  useEffect(() => {
    if (state.status === "ARRIVED") {
      if (settings.haptics) vibrate("arrive");
      navigate("/arrived", { replace: true });
    }
  }, [state.status, navigate, settings.haptics]);

  // voice + haptics for every new step while navigating
  useEffect(() => {
    if (state.status !== "NAVIGATING" || !step) return;
    const key = `${state.stepIndex}:${i18n.language}`;
    if (spoken.current === key) return;
    spoken.current = key;
    if (settings.voice) speak(text(step), i18n.language);
    if (
      settings.haptics &&
      step.type === "turn" &&
      step.turn &&
      step.turn !== "straight"
    )
      vibrate(step.turn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.status,
    state.stepIndex,
    settings.voice,
    settings.haptics,
    i18n.language,
  ]);

  const summary = useMemo(
    () =>
      route
        ? t("navigate.summary", {
            m: Math.round(route.distanceM),
            min: Math.max(1, Math.round(route.etaSec / 60)),
            floors: route.floorsInvolved.map(floorLabel).join(" → "),
          })
        : "",
    [route, t],
  );

  if (state.status === "IDLE" || !destination) {
    return (
      <Screen title={t("navigate.title")}>
        <Card>
          <p>{t("navigate.noDestination")}</p>
          <Link to="/" className="mt-2 inline-block text-blue underline">
            {t("common.home")}
          </Link>
        </Card>
      </Screen>
    );
  }

  const navigating =
    state.status === "NAVIGATING" || state.status === "REROUTING";
  const nextStep = route?.steps[state.stepIndex + 1];
  const floorsUsed = route ? route.floorsInvolved.length - 1 : 0;

  return (
    <Screen
      title={`${destination.code} · ${floorName(destination.floor)}`}
      eyebrow={t("navigate.navigatingTo")}
      actions={
        navigating ? (
          <span
            aria-hidden="true"
            className="mr-1 h-2 w-2 animate-pulse rounded-full bg-green shadow-[0_0_0_4px_rgba(34,197,94,0.25)]"
          />
        ) : undefined
      }
    >
      {!online && route && (
        <p className="text-sm text-orange">{t("offline.lastRoute")}</p>
      )}

      {state.status === "PROCESSING" && (
        <Spinner label={t("navigate.finding")} />
      )}

      {state.status === "ERROR" && state.error && (
        <>
          <ErrorBox
            message={t(`errors.${state.error.code}`, {
              defaultValue: state.error.message,
            })}
            onRetry={nav.retry}
          />
          {state.error.code === "NO_ACCESSIBLE_ROUTE" && (
            <Button
              variant="secondary"
              onClick={() => update({ stepFree: false })}
            >
              {t("navigate.allowStairs")}
            </Button>
          )}
          {(state.error.code === "NETWORK" ||
            state.error.code === "TIMEOUT") && (
            <Button variant="secondary" onClick={() => void nav.useLastRoute()}>
              {t("offline.showLast")}
            </Button>
          )}
          {state.error.code === "POSITION_OFF_GRAPH" && (
            <Link to="/position?next=navigate" className="text-blue underline">
              {t("navigate.setPosition")}
            </Link>
          )}
        </>
      )}

      {route && floors.data && current && (
        <>
          {state.status === "REROUTING" && (
            <p
              role="status"
              className="rounded-xl bg-orange px-3 py-2 font-semibold text-bg"
            >
              {t("navigate.rerouting")}
            </p>
          )}

          {state.status === "ROUTE_READY" ? (
            <Card className="!p-3.5">
              <div className="flex items-center gap-3">
                <IconTile icon="nav" tone="red" size="lg" />
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-text3">
                    {t("navigate.preview")}
                  </p>
                  <p className="text-[15px] font-semibold">{summary}</p>
                  {route.accessible && (
                    <p className="mt-0.5 flex items-center gap-1 text-[12px] text-green">
                      <Icon name="access" size={13} />{" "}
                      {t("navigate.stepFreeRoute")}
                    </p>
                  )}
                </div>
              </div>
              <RouteOptions current={route} />
            </Card>
          ) : (
            step && (
              <>
                <Card className="!p-3.5">
                  <div
                    aria-live="assertive"
                    aria-atomic="true"
                    className="flex items-center gap-3"
                  >
                    <IconTile
                      icon={stepIcon(step)}
                      tone={
                        step.type === "stairs" || step.type === "elevator"
                          ? "orange"
                          : "blue"
                      }
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      {step.distanceM >= 1 && (
                        <p className="flex items-baseline gap-1.5">
                          <span className="text-[26px] font-bold leading-none tracking-tight">
                            {Math.round(step.distanceM)}
                          </span>
                          <span className="text-[12px] text-text2">m</span>
                        </p>
                      )}
                      <p
                        className={`${step.distanceM >= 1 ? "mt-1 text-[13px] text-text2" : "text-[18px] font-bold"} leading-snug`}
                      >
                        {text(step)}
                      </p>
                    </div>
                  </div>
                </Card>
                <div className="flex items-center justify-between gap-3 rounded-[10px] border border-line bg-bg2 px-3 py-2.5 text-[11.5px]">
                  <span className="flex min-w-0 items-center gap-2 text-text2">
                    {nextStep && (
                      <>
                        <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded bg-orange/15 text-orange">
                          <Icon
                            name={stepIcon(nextStep)}
                            size={11}
                            strokeWidth={2.2}
                          />
                        </span>
                        <span className="truncate">
                          {t("navigate.then")} {text(nextStep)}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-text3">
                    {t("navigate.stepOf", {
                      n: state.stepIndex + 1,
                      total: route.steps.length,
                    })}
                  </span>
                </div>
              </>
            )
          )}

          <FloorMap
            floor={current}
            route={route}
            position={nav.position}
            accuracyM={nav.accuracyM}
            destination={destination}
            floors={floors.data}
            onFloorChange={setViewFloor}
            block={block}
            follow={navigating}
            startCode={nav.startRoom}
            className="h-[340px]"
          />

          <RouteTimeline route={route} destinationCode={destination.code} startCode={nav.startRoom} />

          <div className="grid grid-cols-3 gap-2">
            <Stat
              big={t("navigate.minutes", {
                min: Math.max(1, Math.round(route.etaSec / 60)),
              })}
              small={t("navigate.arrival")}
            />
            <Stat
              big={`${Math.round(route.distanceM)} m${floorsUsed ? ` · ${floorsUsed} ${t("navigate.fl")}` : ""}`}
              small={t("navigate.distance")}
            />
            <Stat
              big={
                nav.accuracyM
                  ? `±${Math.round(nav.accuracyM)} m`
                  : t("navigate.manual")
              }
              small={t("navigate.accuracy")}
              green={!!nav.accuracyM}
            />
          </div>

          <div className="flex items-center gap-3 rounded-[13px] border border-line bg-card px-3.5 py-3">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange shadow-[0_0_0_4px_rgba(245,158,11,0.14)]"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[9.5px] font-bold uppercase tracking-[0.06em] text-text3">
                {t("navigate.destination")}
              </p>
              <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
                {destination.code}
                <TypeBadge type={destination.type} small />
              </p>
            </div>
            <span className="font-mono text-[10.5px] font-bold text-red">
              {destination.building} · {floorName(destination.floor)}
            </span>
          </div>

          {state.status === "ROUTE_READY" ? (
            <>
              <div className="grid grid-cols-[2fr_1fr] gap-2">
                <Button onClick={nav.start}>
                  <Icon name="nav" size={16} />
                  {t("navigate.start")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    nav.reset();
                    navigate("/");
                  }}
                >
                  {t("common.cancel")}
                </Button>
              </div>
              <ShareRoute />
            </>
          ) : (
            <>
              <Button className="!min-h-[50px]" onClick={nav.next}>
                {t("navigate.next")}
                <Icon name="arrow-r" size={16} />
              </Button>
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                <button
                  type="button"
                  aria-pressed={settings.voice}
                  onClick={() => update({ voice: !settings.voice })}
                  className={`flex min-h-touch items-center justify-center gap-1.5 rounded-[11px] border text-[12.5px] font-semibold ${focus} ${
                    settings.voice
                      ? "border-blue bg-blue text-white"
                      : "border-line bg-card text-text"
                  }`}
                >
                  <Icon name="volume" size={14} />
                  {settings.voice
                    ? t("navigate.voiceOn")
                    : t("navigate.voiceOff")}
                </button>
                <button
                  type="button"
                  aria-pressed={settings.stepFree}
                  onClick={() => {
                    switchedAccess.current = true;
                    update({ stepFree: !settings.stepFree });
                  }}
                  className={`flex min-h-touch items-center justify-center gap-1.5 rounded-[11px] border text-[12.5px] font-semibold ${focus} ${
                    settings.stepFree
                      ? "border-green bg-green/20 text-green"
                      : "border-line bg-card text-text"
                  }`}
                >
                  <Icon name="access" size={14} />
                  {t("navigate.access")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    nav.reset();
                    navigate("/");
                  }}
                  className={`flex min-h-touch items-center justify-center gap-1.5 rounded-[11px] border border-red/40 bg-card text-[12.5px] font-semibold text-red ${focus}`}
                >
                  <Icon name="stop" size={13} />
                  {t("navigate.end")}
                </button>
                <ShareRoute compact />
              </div>
            </>
          )}

          {state.status !== "ROUTE_READY" && nav.positionSource !== "wifi" && (
            <Button
              variant="ghost"
              onClick={() => nav.simulateWalk({ intervalMs: 700, noiseM: 0.5 })}
            >
              <Icon name="wave" size={15} />
              {t("navigate.simulate")}
            </Button>
          )}

          <details className="rounded-[13px] border border-line bg-card px-3.5 py-2.5">
            <summary
              className={`cursor-pointer text-[11px] font-bold uppercase tracking-[0.08em] text-text3 ${focus}`}
            >
              <span id="steps-h">{t("navigate.steps")}</span>
            </summary>
            <ol aria-labelledby="steps-h" className="mt-2 space-y-1">
              {route.steps.map((s) => (
                <li
                  key={s.index}
                  aria-current={
                    state.status !== "ROUTE_READY" &&
                    s.index === state.stepIndex
                      ? "step"
                      : undefined
                  }
                  className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-[13px] ${
                    state.status !== "ROUTE_READY" &&
                    s.index === state.stepIndex
                      ? "bg-cardHi text-text"
                      : s.index < state.stepIndex
                        ? "text-text3"
                        : "text-text2"
                  }`}
                >
                  <Icon name={stepIcon(s)} size={14} />
                  <span className="flex-1">{text(s)}</span>
                  <span className="font-mono text-[10px]">
                    {floorLabel(s.floor)}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
    </Screen>
  );
}

function Stat({
  big,
  small,
  green = false,
}: {
  big: string;
  small: string;
  green?: boolean;
}) {
  return (
    <div className="rounded-[11px] border border-line bg-card px-2.5 py-2">
      <p
        className={`text-[12.5px] font-bold ${green ? "text-green" : "text-text"}`}
      >
        {big}
      </p>
      <p className="mt-0.5 text-[9.5px] text-text3">{small}</p>
    </div>
  );
}

type TimelineNode = {
  kind: "start" | "corridor" | "stairs" | "elevator" | "end";
  label: string;
  sub: string;
};

const floorTag = (f: number) => (f < 0 ? `FB${-f}` : `F${f}`);

/** The route in a few words, like the prototype: start, corridors with metres, stairs/lift, end. */
export function summariseRoute(
  route: Route,
  startCode: string | null,
  destinationCode: string,
  words: {
    start: string;
    end: string;
    corridor: string;
    stairs: string;
    lift: string;
  },
): TimelineNode[] {
  const out: TimelineNode[] = [
    { kind: "start", label: startCode ?? words.start, sub: words.start },
  ];
  let walked = 0;
  const flush = () => {
    if (walked >= 1)
      out.push({
        kind: "corridor",
        label: words.corridor,
        sub: `${Math.round(walked)} m`,
      });
    walked = 0;
  };
  route.steps.forEach((s, i) => {
    if (s.type === "walk" || s.type === "turn") walked += s.distanceM;
    else if (s.type === "stairs" || s.type === "elevator") {
      const to =
        route.steps.slice(i + 1).find((n) => n.floor !== s.floor)?.floor ??
        s.floor;
      flush();
      const d = to - s.floor;
      out.push({
        kind: s.type,
        label: `${s.type === "elevator" ? words.lift : words.stairs} ${d > 0 ? "↑" : "↓"}${Math.abs(d)}`,
        sub: `${floorTag(s.floor)}→${floorTag(to)}`,
      });
    }
  });
  flush();
  out.push({ kind: "end", label: destinationCode, sub: words.end });
  return out;
}

function nearestRoomCode(route: Route): string | null {
  const first = route.steps[0];
  if (!first?.polyline.length) return null;
  const [x, y] = first.polyline[0];
  let best: { code: string; d: number } | null = null;
  for (const l of campus.locations) {
    if (l.floor !== first.floor) continue;
    const d = Math.hypot(l.x - x, l.y - y);
    if (!best || d < best.d) best = { code: l.code, d };
  }
  return best && best.d < 12 ? best.code : null;
}

function RouteTimeline({
  route,
  destinationCode,
  startCode,
}: {
  route: Route;
  destinationCode: string;
  /** the room the user picked; the nearest room is only a guess for WiFi, QR or a map tap */
  startCode?: string | null;
}) {
  const { t } = useTranslation();
  const nodes = useMemo(
    () =>
      summariseRoute(route, startCode ?? nearestRoomCode(route), destinationCode, {
        start: t("navigate.tl.start"),
        end: t("navigate.tl.end"),
        corridor: t("navigate.tl.corridor"),
        stairs: t("navigate.tl.stairs"),
        lift: t("navigate.tl.lift"),
      }),
    [route, destinationCode, startCode, t],
  );
  return (
    <ol
      aria-label={t("navigate.tl.label")}
      className="-mx-1 flex items-start overflow-x-auto px-1 pb-1 [scrollbar-width:none]"
    >
      {nodes.map((n, i) => (
        <li key={i} className="flex min-w-0 flex-1 items-start">
          <span className="flex min-w-[58px] flex-col items-center text-center">
            {n.kind === "stairs" || n.kind === "elevator" ? (
              <span className="flex h-[30px] w-[30px] items-center justify-center rounded-lg bg-blue/15 text-blue">
                <Icon
                  name={n.kind === "elevator" ? "elev" : "stairs"}
                  size={15}
                />
              </span>
            ) : (
              <span
                className={`my-[7px] h-4 w-4 rounded-full ${
                  n.kind === "start"
                    ? "bg-green shadow-[0_0_0_5px_rgba(34,197,94,0.2)]"
                    : n.kind === "end"
                      ? "bg-orange shadow-[0_0_0_5px_rgba(245,158,11,0.2)]"
                      : "bg-[#4b5468]"
                }`}
              />
            )}
            <span className="mt-1.5 whitespace-nowrap text-[12.5px] font-semibold text-text">
              {n.label}
            </span>
            <span className="whitespace-nowrap font-mono text-[10.5px] text-text3">
              {n.sub}
            </span>
          </span>
          {i < nodes.length - 1 && (
            <span
              aria-hidden="true"
              className="mt-[15px] h-px min-w-[8px] flex-1 border-t border-dashed border-lineHi"
            />
          )}
        </li>
      ))}
    </ol>
  );
}

/** Before starting: the same trip as "fastest" (stairs allowed) and "step-free" (lift), like route options in Google Maps. */
function RouteOptions({ current }: { current: Route }) {
  const { t } = useTranslation();
  const nav = useNavigation();
  const { settings, update } = useSettings();
  const [other, setOther] = useState<Route | null | "none">(null);
  const from = nav.position;
  const dest = nav.destination;

  useEffect(() => {
    let alive = true;
    setOther(null);
    if (!from || !dest) return;
    api
      .route({
        from,
        to: { locationId: dest.locationId },
        accessible: !settings.stepFree,
      })
      .then((r) => alive && setOther(r))
      .catch(() => alive && setOther("none"));
    return () => {
      alive = false;
    };
  }, [from?.x, from?.y, from?.floor, dest?.locationId, settings.stepFree]); // eslint-disable-line react-hooks/exhaustive-deps

  // switching option: change the setting, then ask for the route again
  const switched = useRef(false);
  useEffect(() => {
    if (switched.current && dest) {
      switched.current = false;
      void nav.goTo(dest);
    }
  }, [settings.stepFree]); // eslint-disable-line react-hooks/exhaustive-deps

  const fast = settings.stepFree ? (other === "none" ? null : other) : current;
  const free = settings.stepFree ? current : other === "none" ? null : other;
  const option = (kind: "fast" | "free", r: Route | null, active: boolean) => (
    <button
      key={kind}
      type="button"
      aria-pressed={active}
      disabled={!r && other !== null}
      onClick={() => {
        if (active || !r) return;
        switched.current = true;
        update({ stepFree: kind === "free" });
      }}
      className={`flex min-h-touch flex-1 flex-col items-start justify-center rounded-[11px] border px-3 py-2 text-left disabled:opacity-50 ${focus} ${
        active
          ? "border-red/60 bg-red/10"
          : "border-line bg-bg2 hover:bg-cardHi"
      }`}
    >
      <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-text">
        <Icon name={kind === "fast" ? "stairs" : "access"} size={13} />
        {t(kind === "fast" ? "navigate.optFast" : "navigate.optFree")}
      </span>
      <span className="font-mono text-[10.5px] text-text3">
        {r
          ? `${Math.max(1, Math.round(r.etaSec / 60))} min · ${Math.round(r.distanceM)} m`
          : other === null
            ? "…"
            : t("navigate.optNone")}
      </span>
    </button>
  );
  return (
    <div
      role="group"
      aria-label={t("navigate.options")}
      className="mt-3 flex gap-2"
    >
      {option("fast", fast, !settings.stepFree)}
      {option("free", free, settings.stepFree)}
    </div>
  );
}

/** Share this route as a link (opens the app with the same start and destination). */
function ShareRoute({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const nav = useNavigation();
  const [msg, setMsg] = useState<string | null>(null);
  const dest = nav.destination;
  if (!dest) return null;
  const share = async () => {
    const p = nav.position;
    let at = "";
    if (p) {
      const near = LOCATIONS.filter((l) => l.floor === p.floor).sort(
        (a, b) =>
          Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y),
      )[0];
      if (near && byCode(near.code))
        at = `&at=${encodeURIComponent(`${near.building}-${near.floor}-${near.code}`)}`;
    }
    const url = `${window.location.origin}/?to=${encodeURIComponent(dest.code)}${at}`;
    const text = t("navigate.shareText", { place: dest.code });
    try {
      if (navigator.share)
        await navigator.share({ title: "TEDU Guide", text, url });
      else {
        await navigator.clipboard.writeText(url);
        setMsg(t("navigate.linkCopied"));
      }
    } catch {
      /* cancelled */
    }
  };
  return compact ? (
    <button
      type="button"
      onClick={() => void share()}
      aria-label={t("navigate.share")}
      className={`flex min-h-touch w-11 items-center justify-center rounded-[11px] border border-line bg-card text-text ${focus}`}
    >
      <Icon name="share" size={15} />
      {msg && (
        <span role="status" className="sr-only">
          {msg}
        </span>
      )}
    </button>
  ) : (
    <Button variant="ghost" onClick={() => void share()}>
      <Icon name="share" size={15} />
      {msg ?? t("navigate.share")}
    </Button>
  );
}
