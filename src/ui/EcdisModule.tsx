import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type PointerEvent } from "react";
import { Anchor, Crosshair, Map, Minus, Plus, RotateCcw, Trash2 } from "lucide-react";
import { chartScreenToPosition } from "../core/chartView";
import type { ShipDynamicsState } from "../core/shipDynamics";
import type { VesselState } from "../core/navigation";
import {
  assessRoute, bearingDeg, buildRouteLegs, calculateActiveLegNavigation, calculateWheelOverDistanceNm, chartedDepthAt, classifyDepth,
  formatCoordinate, fromGeographicPosition, importGeoJsonChart, resolveActiveLegIndex, toGeographicPosition, TRAINING_CHART_AREAS,
  TRAINING_CHART_HAZARDS, type GeoOrigin, type LocalPosition, type RouteWaypoint,
} from "../core/ecdis";

interface Props {
  ship: ShipDynamicsState;
  targets: VesselState[];
  scenarioRun: number;
}

const WIDTH = 1000;
const HEIGHT = 720;
const SCALE = 42;
const CENTER_X = WIDTH / 2;
const CENTER_Y = HEIGHT / 2;

function toScreen(eastNm: number, northNm: number) {
  return { x: CENTER_X + eastNm * SCALE, y: CENTER_Y - northNm * SCALE };
}

function polygonPoints(points: Array<{ eastNm: number; northNm: number }>) {
  return points.map((point) => {
    const screen = toScreen(point.eastNm, point.northNm);
    return screen.x + "," + screen.y;
  }).join(" ");
}

function polygonPath(outer: Array<{ eastNm: number; northNm: number }>, holes: Array<Array<{ eastNm: number; northNm: number }>> = []) {
  return [outer, ...holes].map((ring) => {
    const points = ring.map((point) => {
      const screen = toScreen(point.eastNm, point.northNm);
      return screen.x + " " + screen.y;
    });
    return points.length ? "M " + points.join(" L ") + " Z" : "";
  }).filter(Boolean).join(" ");
}

function makeWaypoint(index: number, eastNm: number, northNm: number): RouteWaypoint {
  return { id: "WP-" + String(index).padStart(2, "0"), name: "WP " + String(index).padStart(2, "0"), eastNm, northNm };
}

export default function EcdisModule({ ship, targets, scenarioRun }: Props) {
  const [route, setRoute] = useState<RouteWaypoint[]>([]);
  const [routeStart, setRouteStart] = useState<{ eastNm: number; northNm: number } | null>(null);
  const [origin, setOrigin] = useState<GeoOrigin>({ latitudeDeg: 0, longitudeDeg: 0 });
  const [draftM, setDraftM] = useState(7.5);
  const [ukcM, setUkcM] = useState(1.5);
  const [xtdNm, setXtdNm] = useState(0.5);
  const [showDepths, setShowDepths] = useState(true);
  const [dayPalette, setDayPalette] = useState(true);
  const [headUp, setHeadUp] = useState(false);
  const [selectedWaypointId, setSelectedWaypointId] = useState<string | null>(null);
  const [routeEdit, setRouteEdit] = useState(false);
  const [mapCenter, setMapCenter] = useState<LocalPosition | null>(null);
  const [inspectPosition, setInspectPosition] = useState<LocalPosition | null>(null);
  const pointer = useRef<{ id: number; x: number; y: number; center: LocalPosition; moved: boolean } | null>(null);
  const waypointSequence = useRef(1);
  const [chartScale, setChartScale] = useState(1);
  const [activeLegIndex, setActiveLegIndex] = useState(0);
  const [arrivalRadiusNm, setArrivalRadiusNm] = useState(0.05);
  const [safetyDepthM, setSafetyDepthM] = useState(8);
  const [safetyContourM, setSafetyContourM] = useState(10);
  const [shallowContourM, setShallowContourM] = useState(20);
  const [plannedRotDegPerMin, setPlannedRotDegPerMin] = useState(20);
  const routeFileInput = useRef<HTMLInputElement>(null);
  const chartFileInput = useRef<HTMLInputElement>(null);
  const [chartSource, setChartSource] = useState<{ data: unknown; name: string } | null>(null);
  const importedChart = useMemo(() => chartSource ? importGeoJsonChart(chartSource.data, origin, chartSource.name) : null, [chartSource, origin]);
  const chartAreas = importedChart ? importedChart.areas : TRAINING_CHART_AREAS;
  const chartHazards = importedChart ? importedChart.hazards : TRAINING_CHART_HAZARDS;
  const depthAreas = useMemo(() => chartAreas.filter((area) => area.kind !== "land")
    .sort((a, b) => (b.depthM ?? Infinity) - (a.depthM ?? Infinity)), [chartAreas]);

  const [statusMessage, setStatusMessage] = useState("Выберите «Проложить маршрут», чтобы добавить путевые точки.");
  const ownPosition = { eastNm: ship.eastNm, northNm: ship.northNm };
  const requiredDepthM = draftM + ukcM;
  const depthLimitM = Math.max(requiredDepthM, safetyDepthM);
  const depthDisplay = { safetyDepthM: depthLimitM, safetyContourM: Math.max(depthLimitM, safetyContourM), shallowContourM: Math.max(depthLimitM, safetyContourM, shallowContourM) };
  const displayedContour = useMemo(() => {
    const depths = importedChart?.contours.map((contour) => contour.depthM).filter((depth) => depth >= Math.max(requiredDepthM, safetyDepthM, safetyContourM)) ?? [];
    return depths.length ? Math.min(...depths) : null;
  }, [importedChart, requiredDepthM, safetyDepthM, safetyContourM]);
  const monitoringRoute = useMemo(() => routeStart ? [{ id: "OWN-START", name: "OWN SHIP", ...routeStart }, ...route] : route, [route, routeStart]);
  useEffect(() => {
    setActiveLegIndex((current) => resolveActiveLegIndex(monitoringRoute, ownPosition, current, arrivalRadiusNm));
  }, [monitoringRoute, ship.eastNm, ship.northNm, arrivalRadiusNm]);
  useEffect(() => { setActiveLegIndex(0); }, [route, routeStart, scenarioRun]);
  const activeNavigation = useMemo(() => calculateActiveLegNavigation(monitoringRoute, ownPosition, activeLegIndex), [monitoringRoute, activeLegIndex, ship.eastNm, ship.northNm]);
  const crossTrack = useMemo(() => {
    if (!activeNavigation) return null;
    const fraction = activeNavigation.alongTrackNm / Math.max(activeNavigation.legLengthNm, 1e-9);
    const nearestPoint = {
      eastNm: activeNavigation.from.eastNm + (activeNavigation.to.eastNm - activeNavigation.from.eastNm) * fraction,
      northNm: activeNavigation.from.northNm + (activeNavigation.to.northNm - activeNavigation.from.northNm) * fraction,
    };
    return { distanceNm: Math.abs(activeNavigation.crossTrackNm), signedDistanceNm: activeNavigation.crossTrackNm,
      segmentIndex: activeNavigation.activeLegIndex, alongTrackNm: activeNavigation.alongTrackNm, nearestPoint,
      bearingDeg: bearingDeg(activeNavigation.from, activeNavigation.to) };
  }, [activeNavigation]);
  const routeAssessment = useMemo(() => assessRoute(monitoringRoute, chartAreas, chartHazards, depthLimitM), [monitoringRoute, depthLimitM, chartAreas, chartHazards]);
  const legs = useMemo(() => buildRouteLegs(monitoringRoute), [monitoringRoute]);
  const turns = legs.slice(1).flatMap((outgoing, index) => {
    const incoming = legs[index];
    if (incoming.distanceNm < 1e-6 || outgoing.distanceNm < 1e-6) return [];
    const delta = ((outgoing.bearingDeg - incoming.bearingDeg + 540) % 360) - 180;
    const distance = calculateWheelOverDistanceNm(ship.speedKn, plannedRotDegPerMin, delta);
    return [{ point: incoming.to, bearing: incoming.bearingDeg, delta, distance }];
  });
  const ownDepth = chartedDepthAt(ownPosition, chartAreas);
  const selectedWaypoint = route.find((point) => point.id === selectedWaypointId) ?? null;
  const distanceToNext = activeNavigation?.distanceToWaypointNm ?? null;
  const bearingToNext = activeNavigation?.bearingToWaypointDeg ?? null;
  const remainingDistance = activeNavigation?.remainingRouteNm ?? routeAssessment.totalDistanceNm;
  const etaMinutes = ship.speedKn > 0.1 ? remainingDistance / ship.speedKn * 60 : null;
  const geoOwn = toGeographicPosition(ownPosition, origin);
  const center = mapCenter ?? ownPosition;
  const rotation = headUp ? ship.headingDeg : 0;
  const chartView = { center, headingDeg: rotation, pixelsPerMile: SCALE * chartScale, width: WIDTH, height: HEIGHT };
  const centerPoint = toScreen(center.eastNm, center.northNm);
  const mapTransform = `translate(${CENTER_X} ${CENTER_Y}) rotate(${-rotation}) scale(${chartScale}) translate(${-centerPoint.x} ${-centerPoint.y})`;
  const inspectedDepth = inspectPosition ? chartedDepthAt(inspectPosition, chartAreas) : null;
  const ownAlarm = ownDepth === null ? "Нет данных о глубине под судном" : ownDepth < depthLimitM ? "Малая глубина под судном" : null;
  const offTrack = crossTrack && crossTrack.distanceNm > xtdNm;

  const svgPoint = (event: MouseEvent<SVGSVGElement> | PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : null;
  };

  const mapClick = (event: MouseEvent<SVGSVGElement>) => {
    if (pointer.current?.moved) {
      pointer.current = null;
      return;
    }
    const screen = svgPoint(event);
    if (!screen || screen.x < 0 || screen.x > WIDTH || screen.y < 0 || screen.y > HEIGHT) return;
    const position = chartScreenToPosition(screen.x, screen.y, chartView);
    if (!routeEdit) {
      setInspectPosition(position);
      return;
    }
    setRouteStart((current) => current ?? ownPosition);
    const waypoint = makeWaypoint(waypointSequence.current++, Number(position.eastNm.toFixed(3)), Number(position.northNm.toFixed(3)));
    setRoute((current) => [...current, waypoint]);
    setSelectedWaypointId(waypoint.id);
    setStatusMessage("Путевая точка добавлена.");
  };

  const startPan = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    pointer.current = null;
    if (routeEdit) return;
    const screen = svgPoint(event);
    if (screen) pointer.current = { id: event.pointerId, x: screen.x, y: screen.y, center, moved: false };
  };

  const pan = (event: PointerEvent<SVGSVGElement>) => {
    const drag = pointer.current;
    const screen = svgPoint(event);
    if (!drag || drag.id !== event.pointerId || !screen || !event.buttons) return;
    const dx = screen.x - drag.x;
    const dy = screen.y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    if (!drag.moved) event.currentTarget.setPointerCapture(event.pointerId);
    drag.moved = true;
    setMapCenter(chartScreenToPosition(CENTER_X - dx, CENTER_Y - dy, { ...chartView, center: drag.center }));
  };

  const fitChart = () => {
    const points = [
      ...chartAreas.flatMap((area) => area.polygon),
      ...chartHazards.map((hazard) => hazard.position),
      ...(importedChart?.contours.flatMap((contour) => contour.points) ?? []),
      ...(importedChart?.soundings.map((sounding) => sounding.position) ?? []),
    ];
    const bounds = points.reduce((box, point) => ({
      west: Math.min(box.west, point.eastNm), east: Math.max(box.east, point.eastNm),
      south: Math.min(box.south, point.northNm), north: Math.max(box.north, point.northNm),
    }), { west: Infinity, east: -Infinity, south: Infinity, north: -Infinity });
    setHeadUp(false);
    setMapCenter({ eastNm: (bounds.east + bounds.west) / 2, northNm: (bounds.north + bounds.south) / 2 });
    setChartScale(Math.min(18, WIDTH * 0.88 / (SCALE * Math.max(0.01, bounds.east - bounds.west)),
      HEIGHT * 0.88 / (SCALE * Math.max(0.01, bounds.north - bounds.south))));
  };

  const removeLastWaypoint = () => {
    if (route.length <= 1) setRouteStart(null);
    setRoute((current) => current.slice(0, -1));
    setSelectedWaypointId(null);
    setStatusMessage("Последняя маршрутная точка удалена.");
  };

  const clearRoute = () => {
    setRoute([]);
    setRouteStart(null);
    setActiveLegIndex(0);
    setSelectedWaypointId(null);
    setStatusMessage("Маршрут очищен.");
  };

  const updateWaypoint = (id: string, field: "eastNm" | "northNm", value: string) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    setRoute((current) => current.map((point) => point.id === id ? { ...point, [field]: Number(number.toFixed(3)) } : point));
  };

  const moveWaypoint = (id: string, offset: number) => {
    setRoute((current) => {
      const index = current.findIndex((point) => point.id === id);
      const destination = index + offset;
      if (index < 0 || destination < 0 || destination >= current.length) return current;
      const next = [...current];
      [next[index], next[destination]] = [next[destination], next[index]];
      return next;
    });
  };

  const exportRouteGpx = () => {
    const points = route.map((point) => {
      const geo = toGeographicPosition(point, origin);
      const safeName = point.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;").replaceAll("\'", "&apos;");
      return `    <rtept lat="${geo.latitudeDeg.toFixed(7)}" lon="${geo.longitudeDeg.toFixed(7)}"><name>${safeName}</name></rtept>`;
    }).join("\n");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="OpenOOW" xmlns="http://www.topografix.com/GPX/1/1"><rte><name>OpenOOW route</name>
${points}
</rte></gpx>`;
    const url = URL.createObjectURL(new Blob([xml], { type: "application/gpx+xml;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "openoow-route.gpx";
    anchor.click();
    URL.revokeObjectURL(url);
    setStatusMessage("Маршрут экспортирован в GPX.");
  };

  const importRouteGpx = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const xml = new DOMParser().parseFromString(await file.text(), "application/xml");
      if (xml.querySelector("parsererror")) throw new Error("Некорректный XML");
      const routePoints = Array.from(xml.getElementsByTagNameNS("*", "rtept"));
      const points = routePoints.length ? routePoints : Array.from(xml.getElementsByTagNameNS("*", "wpt"));
      if (!points.length) throw new Error("В GPX нет маршрутных точек");
      const imported = points.map((point, index) => {
        const lat = Number(point.getAttribute("lat") ?? NaN);
        const lon = Number(point.getAttribute("lon") ?? NaN);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          throw new Error("Некорректные координаты GPX");
        }
        const local = fromGeographicPosition({ latitudeDeg: lat, longitudeDeg: lon }, origin);
        return { ...makeWaypoint(index + 1, Number(local.eastNm.toFixed(3)), Number(local.northNm.toFixed(3))),
          name: point.getElementsByTagNameNS("*", "name")[0]?.textContent?.trim() || "WP " + String(index + 1).padStart(2, "0") };
      });
      setRouteStart(ownPosition);
      setRoute(imported);
      waypointSequence.current = imported.length + 1;
      setActiveLegIndex(0);
      setSelectedWaypointId(null);
      setStatusMessage(`Импортировано маршрутных точек: ${imported.length}.`);
    } catch (error) {
      setStatusMessage("Ошибка импорта GPX: " + (error instanceof Error ? error.message : "неизвестная ошибка"));
    } finally {
      event.target.value = "";
    }
  };

  const importChartGeoJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    try {
      const collections = await Promise.all(files.map(async (file) => {
        const parsed: unknown = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== "object" || (parsed as { type?: unknown }).type !== "FeatureCollection" ||
            !Array.isArray((parsed as { features?: unknown }).features)) {
          throw new Error(file.name + ": ожидается GeoJSON FeatureCollection");
        }
        return (parsed as { features: unknown[] }).features;
      }));
      const merged = { type: "FeatureCollection", features: collections.flat() };
      const chartName = files.map((file) => file.name).join(", ");
      const chart = importGeoJsonChart(merged, origin, chartName);
      setChartSource({ data: merged, name: chartName });
      setStatusMessage(`Карта загружена: ${chart.featureCount} объектов; площади ${chart.areas.length}, опасности ${chart.hazards.length}, изобаты ${chart.contours.length}, промеры ${chart.soundings.length}.`);
    } catch (error) {
      setStatusMessage("Ошибка загрузки карты: " + (error instanceof Error ? error.message : "неизвестная ошибка"));
    } finally {
      event.target.value = "";
    }
  };

  const updateOrigin = (field: keyof GeoOrigin, value: string) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    setOrigin((current) => ({ ...current, [field]: Math.max(field === "latitudeDeg" ? -89.9 : -180, Math.min(field === "latitudeDeg" ? 89.9 : 180, number)) }));
  };

  const safetyMessage = [offTrack ? "Выход за пределы XTD" : null, ownAlarm].filter(Boolean).join(" · ");
  const routeStatus = route.length === 0 ? "Маршрут не задан" : routeAssessment.safe ? "Маршрут проверен" : "Проверьте маршрут";
  return <section className={dayPalette ? "ecdis-workspace ecdis-day" : "ecdis-workspace"}>
    <div className="ecdis-toolbar">
      <div className="ecdis-chart-title"><Map size={17}/><div><b>ECDIS · ЭЛЕКТРОННАЯ КАРТА</b><small>{importedChart ? importedChart.name + " · GEOJSON WGS-84" : "Учебная акватория · локальная сетка"}</small></div></div>
      <div className="ecdis-toolbar-actions">
        <span className={routeAssessment.safe ? "ecdis-status safe" : route.length >= 1 ? "ecdis-status danger" : "ecdis-status idle"}>{routeStatus}</span>
        <button type="button" className={routeEdit ? "ecdis-tool active" : "ecdis-tool"} onClick={() => setRouteEdit((value) => !value)}>{routeEdit ? "Завершить прокладку" : "Проложить маршрут"}</button>
      </div>
    </div>
    <div className="ecdis-layout">
      <section className="ecdis-chart-panel">
        <div className="ecdis-map-meta"><span>{mapCenter ? "Свободный обзор" : "По судну"} · {headUp ? "Курс вверху" : "Север вверху"}</span><span>Глубины в метрах</span><span>Ширина поля {(WIDTH / chartView.pixelsPerMile).toFixed(1)} мили</span></div>
        {safetyMessage && <p className="ecdis-live-warning" role="status">{safetyMessage}</p>}
        <svg className={"ecdis-chart" + (routeEdit ? " ecdis-plotting" : "")}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Учебная электронная навигационная карта"
          onClick={mapClick} onPointerDown={startPan} onPointerMove={pan} onPointerCancel={() => { pointer.current = null; }}>
          <defs>
            <pattern id="ecdis-grid" width={SCALE} height={SCALE} patternUnits="userSpaceOnUse">
              <path d={`M ${SCALE} 0 L 0 0 0 ${SCALE}`} fill="none" stroke="#31505a" strokeWidth="1"/>
            </pattern>
            <pattern id="ecdis-land-pattern" width="12" height="12" patternUnits="userSpaceOnUse">
              <path d="M0 12 L12 0" stroke="#6d7354" strokeWidth="1" opacity=".35"/>
            </pattern>
          </defs>
          <rect width={WIDTH} height={HEIGHT} className="ecdis-uncovered-water"/>
          <g transform={mapTransform}>
            <rect x="-10000" y="-10000" width="20000" height="20000" fill="url(#ecdis-grid)"/>
            {Array.from({ length: 25 }, (_, index) => index - 12).map((east) => <text key={"e"+east} x={CENTER_X + east * SCALE + 3} y="16" className="ecdis-grid-label">{east} E</text>)}
            {Array.from({ length: 18 }, (_, index) => index - 9).map((north) => <text key={"n"+north} x="4" y={CENTER_Y - north * SCALE - 3} className="ecdis-grid-label">{north} N</text>)}
            {depthAreas.map((area) => {
              const p = toScreen(area.polygon[0].eastNm, area.polygon[0].northNm);
              const depthClass = classifyDepth(area.depthM ?? null, depthDisplay);
              return <g key={area.id}>
                <path d={polygonPath(area.polygon, area.holes)} fillRule="evenodd" className={`ecdis-area ecdis-area-${depthClass}`}/>
                {showDepths && area.depthM !== undefined && area.kind !== "charted" &&
                  <text x={p.x+8} y={p.y-6} className="ecdis-depth-label">{area.depthM.toFixed(1)} м · {area.name}</text>}
              </g>;
            })}
            <rect x="-10000" y="-10000" width="20000" height="20000" fill="url(#ecdis-grid)" opacity=".25" pointerEvents="none"/>
            {chartAreas.filter((area) => area.kind === "land").map((area) => <path key={area.id} d={polygonPath(area.polygon, area.holes)} fillRule="evenodd" className="ecdis-land"/>)}
            {importedChart?.contours.map((contour) => {
              const isSafety = contour.depthM === displayedContour;
              return (showDepths || isSafety) && <polyline key={contour.id} points={polygonPoints(contour.points)} className={isSafety ? "ecdis-imported-contour ecdis-safety-contour" : "ecdis-imported-contour"}><title>{contour.depthM.toFixed(1)} м</title></polyline>;
            })}
            {showDepths && importedChart?.soundings.map((sounding) => {
              const p = toScreen(sounding.position.eastNm, sounding.position.northNm);
              return <g key={sounding.id} className={sounding.depthM < depthLimitM ? "ecdis-imported-sounding ecdis-sounding-danger" : "ecdis-imported-sounding"}><circle cx={p.x} cy={p.y} r="2"/><text x={p.x+4} y={p.y-3}>{sounding.depthM.toFixed(1)}</text></g>;
            })}
            {chartHazards.map((hazard) => { const point = toScreen(hazard.position.eastNm, hazard.position.northNm); return <g key={hazard.id}><circle cx={point.x} cy={point.y} r={hazard.radiusNm*SCALE} className="ecdis-hazard-zone"/><path d={`M ${point.x-8} ${point.y-8} L ${point.x+8} ${point.y+8} M ${point.x+8} ${point.y-8} L ${point.x-8} ${point.y+8}`} className="ecdis-hazard-mark"/><text x={point.x+12} y={point.y-10} className="ecdis-hazard-label">{hazard.name}</text></g>; })}
            {monitoringRoute.length > 1 && <polyline points={polygonPoints(monitoringRoute)} className="ecdis-route-halo"/>}
            {monitoringRoute.length > 1 && <polyline points={polygonPoints(monitoringRoute)} className="ecdis-route-line"/>}
            {activeNavigation && <line x1={toScreen(activeNavigation.from.eastNm,activeNavigation.from.northNm).x} y1={toScreen(activeNavigation.from.eastNm,activeNavigation.from.northNm).y} x2={toScreen(activeNavigation.to.eastNm,activeNavigation.to.northNm).x} y2={toScreen(activeNavigation.to.eastNm,activeNavigation.to.northNm).y} className="ecdis-active-leg"/>}
            {turns.map(({point, bearing, distance}) => {
              if (distance === null || distance <= 0) return null;
              const angle = bearing * Math.PI / 180;
              const p = toScreen(point.eastNm - Math.sin(angle) * distance, point.northNm - Math.cos(angle) * distance);
              return <g key={"wol-"+point.id} className="ecdis-wheel-over"><circle cx={p.x} cy={p.y} r="7"/><text x={p.x+9} y={p.y-7}>WOL</text></g>;
            })}
            {activeNavigation && [-1, 1].map((side) => {
              const { from, to, legLengthNm } = activeNavigation;
              const dx = ((to.northNm - from.northNm) / legLengthNm) * xtdNm * side;
              const dy = -((to.eastNm - from.eastNm) / legLengthNm) * xtdNm * side;
              const start = toScreen(from.eastNm + dx, from.northNm + dy);
              const end = toScreen(to.eastNm + dx, to.northNm + dy);
              return <line key={side} x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="ecdis-xtd-limit"/>;
            })}
            {crossTrack && <line x1={toScreen(ownPosition.eastNm,ownPosition.northNm).x} y1={toScreen(ownPosition.eastNm,ownPosition.northNm).y} x2={toScreen(crossTrack.nearestPoint.eastNm,crossTrack.nearestPoint.northNm).x} y2={toScreen(crossTrack.nearestPoint.eastNm,crossTrack.nearestPoint.northNm).y} className="ecdis-xte-line"/>}
            {route.map((point,index) => { const p=toScreen(point.eastNm,point.northNm); return <g key={point.id} className="ecdis-waypoint" onClick={(event)=>{event.stopPropagation();setSelectedWaypointId(point.id);}}><circle cx={p.x} cy={p.y} r="9"/><text x={p.x+12} y={p.y-10}>{index+1}</text></g>; })}
            {targets.map((target) => { const p=toScreen(target.xNm,target.yNm); return <g key={target.id} className="ecdis-target"><path d={`M ${p.x} ${p.y-8} L ${p.x+7} ${p.y+7} L ${p.x-7} ${p.y+7} Z`}/><text x={p.x+11} y={p.y+4}>{target.id}</text></g>; })}
            {(() => { const p=toScreen(ownPosition.eastNm,ownPosition.northNm); return <g className="ecdis-own-ship" transform={`translate(${p.x} ${p.y}) rotate(${ship.headingDeg})`}><path d="M0 -15 L8 11 L0 7 L-8 11 Z"/><circle r="19"/></g>; })()}
          </g>
          <g transform={headUp ? `rotate(${-ship.headingDeg} 945 54)` : undefined}><path d="M 945 73 L 945 29 M 935 42 L 945 29 L 955 42" className="ecdis-north-arrow"/><text x="945" y="22" textAnchor="middle" className="ecdis-north-label">N</text></g>
          <rect x="10" y="10" width="190" height="42" className="ecdis-map-readout-bg"/>
          <text x="20" y="27" className="ecdis-map-readout">OWN SHIP · {ship.headingDeg.toFixed(0)}°T</text>
          <text x="20" y="42" className="ecdis-map-readout">{ship.speedKn.toFixed(1)} kn · {formatCoordinate(geoOwn.latitudeDeg,true)}</text>
          <rect x="10" y={HEIGHT-37} width="225" height="27" className="ecdis-map-readout-bg"/>
          <text x="20" y={HEIGHT-19} className="ecdis-map-readout">{formatCoordinate(geoOwn.longitudeDeg,false)} · WGS-84</text>
        </svg>
        <div className="ecdis-map-legend"><span><i className="ecdis-legend-own"/>Своё судно</span><span><i className="ecdis-legend-target"/>Цель</span><span><i className="ecdis-legend-route"/>Маршрут</span><span><i className="ecdis-legend-danger"/>Опасность</span><span><i className="ecdis-legend-shallow"/>Малая глубина</span></div>
        <div className="ecdis-map-actions">
          <button type="button" className="ecdis-tool" onClick={() => chartFileInput.current?.click()}>ЗАГРУЗИТЬ GEOJSON</button>{importedChart && <button type="button" className="ecdis-tool" onClick={() => {setChartSource(null);setStatusMessage("Возвращена учебная карта.");}}>УЧЕБНАЯ КАРТА</button>}<input ref={chartFileInput} type="file" accept=".geojson,.json,application/geo+json,application/json" multiple hidden onChange={importChartGeoJson}/>
          <button type="button" className="ecdis-tool" aria-pressed={headUp} onClick={() => setHeadUp(!headUp)}>{headUp ? "Курс вверху" : "Север вверху"}</button>
          <button type="button" className="ecdis-tool" aria-label="Приблизить карту" disabled={chartScale >= 18} onClick={() => setChartScale(Math.min(18, chartScale * 1.45))}><Plus size={16}/></button>
          <button type="button" className="ecdis-tool" aria-label="Отдалить карту" disabled={chartScale <= 0.25} onClick={() => setChartScale(Math.max(0.25, chartScale / 1.45))}><Minus size={16}/></button>
          <button type="button" className="ecdis-tool" onClick={() => setMapCenter(null)}><Crosshair size={15}/>К судну</button>
          <button type="button" className="ecdis-tool" onClick={fitChart}>Вся карта</button>
          <button type="button" className="ecdis-tool" aria-pressed={showDepths} onClick={() => setShowDepths(!showDepths)}>Отметки глубин</button>
          <button type="button" className="ecdis-tool" aria-pressed={!dayPalette} onClick={() => setDayPalette(!dayPalette)}>{dayPalette ? "День" : "Ночь"}</button>
        </div>
        {inspectPosition && <p className="ecdis-inspection">Точка на карте: {inspectPosition.eastNm.toFixed(3)} E / {inspectPosition.northNm.toFixed(3)} N · {inspectedDepth === null ? "глубина неизвестна" : `глубина ${inspectedDepth.toFixed(1)} м`}</p>}
      </section>
      <aside className="ecdis-side-panel">
        <section className="ecdis-data-block">
          <div className="ecdis-block-heading"><span>OWN SHIP DATA</span><b>ПАРАМЕТРЫ</b></div>
          <div className="ecdis-readout-grid">
            <div><small>ПОЗИЦИЯ E</small><b>{ship.eastNm.toFixed(3)} NM</b></div><div><small>ПОЗИЦИЯ N</small><b>{ship.northNm.toFixed(3)} NM</b></div>
            <div><small>КУРС</small><b>{ship.headingDeg.toFixed(1)}° T</b></div><div><small>СКОРОСТЬ</small><b>{ship.speedKn.toFixed(1)} kn</b></div>
            <div><small>ГЛУБИНА КАРТЫ</small><b>{ownDepth === null ? "НЕТ ДАННЫХ" : ownDepth.toFixed(1) + " m"}</b></div><div><small>ТРЕБУЕМАЯ</small><b>{requiredDepthM.toFixed(1)} m</b></div>
          </div>
        </section>
        <section className="ecdis-data-block">
          <div className="ecdis-block-heading"><span>ROUTE MONITORING</span><b>КОНТРОЛЬ МАРШРУТА</b></div>
          <div className="ecdis-readout-grid">
            <div><small>XTE</small><b className={crossTrack && crossTrack.distanceNm>xtdNm ? "ecdis-alarm-text" : ""}>{crossTrack ? crossTrack.distanceNm.toFixed(3)+" NM" : "—"}</b></div>
            <div><small>XTD LIMIT</small><b>{xtdNm.toFixed(2)} NM</b></div>
            <div><small>ACTIVE LEG</small><b>{activeNavigation ? `${activeNavigation.from.name} → ${activeNavigation.to.name}` : "—"}</b></div>
            
            <div><small>BEARING TO WP</small><b>{bearingToNext === null ? "—" : bearingToNext.toFixed(1)+"° T"}</b></div>
            <div><small>DISTANCE TO WP</small><b>{distanceToNext === null ? "—" : distanceToNext.toFixed(2)+" NM"}</b></div>
            <div><small>ROUTE LENGTH</small><b>{routeAssessment.totalDistanceNm.toFixed(2)} NM</b></div>
            <div><small>ETA AT CURRENT SOG</small><b>{etaMinutes === null ? "—" : Math.round(etaMinutes)+" min"}</b></div>
            <div><small>ARRIVAL RADIUS</small><b>{arrivalRadiusNm.toFixed(2)} NM</b></div>
          </div>
          <label className="ecdis-setting"><span>Радиус прибытия WP, NM</span><input type="number" min="0.01" max="0.5" step="0.01" value={arrivalRadiusNm} onChange={(event)=>setArrivalRadiusNm(Math.max(0.01,Math.min(0.5,Number(event.target.value)||0.05)))}/></label>
          <label className="ecdis-setting"><span>Допуск XTD, NM</span><input type="number" min="0.05" max="5" step="0.05" value={xtdNm} onChange={(event)=>setXtdNm(Math.max(0.05,Math.min(5,Number(event.target.value)||0.05)))}/></label>

          <label className="ecdis-setting"><span>Осадка судна, м</span><input type="number" min="0.5" max="30" step="0.1" value={draftM} onChange={(event)=>setDraftM(Math.max(0.5,Math.min(30,Number(event.target.value)||0.5)))}/></label>
          <label className="ecdis-setting"><span>Запас под килем, м</span><input type="number" min="0" max="20" step="0.1" value={ukcM} onChange={(event)=>setUkcM(Math.max(0,Math.min(20,Number(event.target.value)||0)))}/></label>
          <label className="ecdis-setting"><span>Safety depth, м</span><input type="number" min="0" max="100" step="0.5" value={safetyDepthM} onChange={(event)=>setSafetyDepthM(Math.max(0,Math.min(100,Number(event.target.value)||0)))}/></label>
          <label className="ecdis-setting"><span>Safety contour, м</span><input type="number" min="0" max="100" step="0.5" value={safetyContourM} onChange={(event)=>setSafetyContourM(Math.max(safetyDepthM,Math.min(100,Number(event.target.value)||safetyDepthM)))}/></label>
          <label className="ecdis-setting"><span>Shallow contour, м</span><input type="number" min="0" max="200" step="0.5" value={shallowContourM} onChange={(event)=>setShallowContourM(Math.max(safetyContourM,Math.min(200,Number(event.target.value)||safetyContourM)))}/></label>
          <label className="ecdis-setting"><span>Плановый ROT, °/мин</span><input type="number" min="1" max="60" step="1" value={plannedRotDegPerMin} onChange={(event)=>setPlannedRotDegPerMin(Math.max(1,Math.min(60,Number(event.target.value)||1)))}/></label>

        </section>
        <section className="ecdis-data-block">
          <div className="ecdis-block-heading"><span>ROUTE PLAN</span><b>ПЛАНИРОВАНИЕ</b></div>
          <div className="ecdis-route-actions"><button type="button" className="ecdis-tool" onClick={() => routeFileInput.current?.click()}>ИМПОРТ GPX</button><input ref={routeFileInput} type="file" accept=".gpx,.xml,application/gpx+xml,application/xml,text/xml" hidden onChange={importRouteGpx}/><button type="button" className="ecdis-tool" onClick={exportRouteGpx} disabled={!route.length}>ЭКСПОРТ GPX</button><button type="button" className="ecdis-tool" onClick={removeLastWaypoint} disabled={!route.length}><Trash2 size={13}/> УДАЛИТЬ ПОСЛЕДНЮЮ</button><button type="button" className="ecdis-tool" onClick={clearRoute} disabled={!route.length}><RotateCcw size={13}/> ОЧИСТИТЬ</button></div>
          <div className="ecdis-waypoint-list">{route.length ? route.map((point,index)=>{const geo=toGeographicPosition(point,origin);return <button type="button" key={point.id} className={selectedWaypointId===point.id?"ecdis-waypoint-row selected":"ecdis-waypoint-row"} onClick={()=>setSelectedWaypointId(point.id)}><b>{index+1}. {point.name}</b><span>{point.eastNm.toFixed(2)} E / {point.northNm.toFixed(2)} N NM</span><small>{formatCoordinate(geo.latitudeDeg,true)} · {formatCoordinate(geo.longitudeDeg,false)}</small></button>;}) : <p>Маршрут пока не задан. Включите прокладку и добавьте точки на карте.</p>}</div>
          {selectedWaypoint && <div className="ecdis-selected-waypoint"><b>{selectedWaypoint.name}</b>
            <label className="ecdis-setting"><span>E, NM</span><input type="number" step="0.001" value={selectedWaypoint.eastNm} onChange={(event)=>updateWaypoint(selectedWaypoint.id,"eastNm",event.target.value)}/></label>
            <label className="ecdis-setting"><span>N, NM</span><input type="number" step="0.001" value={selectedWaypoint.northNm} onChange={(event)=>updateWaypoint(selectedWaypoint.id,"northNm",event.target.value)}/></label>
            <div className="ecdis-route-actions"><button type="button" className="ecdis-tool" onClick={()=>moveWaypoint(selectedWaypoint.id,-1)}>ВЫШЕ</button><button type="button" className="ecdis-tool" onClick={()=>moveWaypoint(selectedWaypoint.id,1)}>НИЖЕ</button><button type="button" className="ecdis-tool" onClick={()=>{if(route.length<=1)setRouteStart(null);setRoute((current)=>current.filter((point)=>point.id!==selectedWaypoint.id));}}>УДАЛИТЬ WP</button></div>
          </div>}
          {turns.length > 0 && <div className="ecdis-selected-waypoint"><b>Точки начала поворота</b>
            {turns.map(({point, delta, distance}) => <small key={point.id}>{point.name}: {distance === null ? "—" : `${distance.toFixed(3)} мили до точки`} · поворот {Math.abs(delta).toFixed(0)}°</small>)}
          </div>}
        </section>
        <section className="ecdis-data-block">
          <div className="ecdis-block-heading"><span>SAFETY CHECK</span><b>ПРОВЕРКА БЕЗОПАСНОСТИ</b></div>
          <div className={routeAssessment.safe ? "ecdis-safety-box safe" : "ecdis-safety-box danger"}>
            <b>{route.length < 1 ? "Маршрут не задан" : routeAssessment.safe ? "Пересечений не выявлено" : "Есть предупреждения"}</b>
            <span>Требуемая глубина: {requiredDepthM.toFixed(1)} м · Порог проверки: {depthLimitM.toFixed(1)} м · минимум на маршруте: {routeAssessment.minimumChartedDepthM === null ? "нет данных" : routeAssessment.minimumChartedDepthM.toFixed(1) + " м"}</span>
            {importedChart && <small>Показанная безопасная изобата: {displayedContour === null ? "нет подходящей изобаты в данных" : `${displayedContour.toFixed(1)} м`}</small>}
            <small>Проверка по оси маршрута. Линии XTD показывают предел поперечного отклонения.</small>

            {routeAssessment.warnings.length ? routeAssessment.warnings.map((warning,index)=><small key={index}>{warning}</small>) : <small>Проверка выполнена по имеющимся данным учебной карты.</small>}
          </div>
        </section>
        <section className="ecdis-data-block">
          <div className="ecdis-block-heading"><span>CHART REFERENCE</span><b>КООРДИНАТНАЯ ОСНОВА</b></div>
          <label className="ecdis-setting"><span>Широта начала, °</span><input type="number" min="-89.9" max="89.9" step="0.0001" value={origin.latitudeDeg} onChange={(event)=>updateOrigin("latitudeDeg",event.target.value)}/></label>
          <label className="ecdis-setting"><span>Долгота начала, °</span><input type="number" min="-180" max="180" step="0.0001" value={origin.longitudeDeg} onChange={(event)=>updateOrigin("longitudeDeg",event.target.value)}/></label>
          <p className="ecdis-disclaimer">Если загружена GeoJSON-карта, она должна быть в WGS-84 и содержать распознаваемые свойства объектов. Для S-57/S-101 требуется предварительная конвертация; бинарные ENC и S-52 пока не поддерживаются. Учебная карта синтетическая. Данные не сертифицированы и не пригодны для реального судовождения. Географические координаты вычисляются относительно заданной точки начала в локальной плоской системе.</p>
        </section>
      </aside>
    </div>
    <div className="ecdis-statusbar"><span><Anchor size={13}/> ECDIS TRAINING MODE</span><span>{route.length} WAYPOINTS · {legs.length} LEGS</span><span>{targets.length} учебных целей</span><span>{statusMessage}</span></div>
  </section>;
}
