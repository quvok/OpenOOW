import { useEffect, useRef, useState } from "react";
import { Binoculars, Compass } from "lucide-react";
import type { ShipDynamicsState } from "../core/shipDynamics";
import type { VesselState } from "../core/navigation";
import { createBridgeScene } from "./bridgeScene";

interface Props {
  ship: ShipDynamicsState;
  targets: VesselState[];
  visibilityNm: number;
  autopilotEngaged: boolean;
  onThrottle: (value: number) => void;
  onRudder: (value: number) => void;
}

const DIRECTIONS = [
  { angle: -90, label: "Левый борт" },
  { angle: 0, label: "Прямо" },
  { angle: 90, label: "Правый борт" },
];

export default function BridgeView({ ship, targets, visibilityNm, autopilotEngaged, onThrottle, onRudder }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createBridgeScene> | null>(null);
  const [lookDeg, setLookDeg] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const direction = ((ship.headingDeg + lookDeg) % 360 + 360) % 360;
  const latest = useRef({ ship, targets, lookDeg, zoom, visibilityNm });
  latest.current = { ship, targets, lookDeg, zoom, visibilityNm };
  const refresh = () => {
    const view = latest.current;
    scene.current?.render(view.ship, view.targets, view.lookDeg, view.zoom ? 3.5 : 1, view.visibilityNm);
  };

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let view: ReturnType<typeof createBridgeScene>;
    try {
      view = createBridgeScene(element);
    } catch {
      setUnavailable(true);
      return;
    }
    scene.current = view;
    const size = () => {
      view.resize(element.clientWidth, element.clientHeight);
      refresh();
    };
    const observer = new ResizeObserver(size);
    observer.observe(element);
    size();
    return () => {
      observer.disconnect();
      scene.current = null;
      view.destroy();
    };
  }, []);

  useEffect(refresh, [ship, targets, lookDeg, zoom, visibilityNm]);

  return <section className="bridge-view" aria-label="Ходовой мостик">
    <div className="bridge-stage">
      <div className="bridge-canvas" ref={host}/>
      {unavailable && <p className="bridge-unavailable" role="status">Для вида с мостика требуется WebGL 2. Для навигации доступны РЛС и ECDIS.</p>}
      <div className="bridge-instrument"><Compass size={18} aria-hidden="true"/><div><small>НАПРАВЛЕНИЕ ВЗГЛЯДА</small><b>{String(Math.round(direction) % 360).padStart(3, "0")}°T</b></div></div>
      <span className="bridge-visibility">Видимость {visibilityNm.toFixed(1)} мили</span>
    </div>
    <div className="bridge-console">
      <section className="panel">
        <h2>Обзор с мостика</h2>
        <div className="bridge-actions">
          {DIRECTIONS.map(({ angle, label }) => <button key={angle} type="button" className={lookDeg === angle ? "primary" : "secondary"} aria-pressed={lookDeg === angle} onClick={() => setLookDeg(angle)}>{label}</button>)}
          <button type="button" className={zoom ? "primary" : "secondary"} aria-pressed={zoom} onClick={() => setZoom(!zoom)}><Binoculars size={16} aria-hidden="true"/>Бинокль</button>
        </div>
        <label className="bridge-control">Поворот взгляда <output>{lookDeg}°</output>
          <input type="range" min={-130} max={130} value={lookDeg} onChange={(event) => setLookDeg(Number(event.target.value))}/>
        </label>
      </section>
      <section className="panel">
        <h2>Управление судном</h2>
        <label className="bridge-control">Телеграф двигателя <output>{Math.round(ship.throttlePercent)}%</output>
          <input type="range" min={0} max={100} value={ship.throttlePercent} onChange={(event) => onThrottle(Number(event.target.value))}/>
        </label>
        <label className="bridge-control">Команда руля <output>{ship.rudderDeg.toFixed(0)}°</output>
          <input type="range" min={-35} max={35} disabled={autopilotEngaged} value={ship.rudderDeg} onChange={(event) => onRudder(Number(event.target.value))}/>
        </label>
        <small>{autopilotEngaged ? "Рулём управляет автопилот РЛС" : `Фактический угол руля ${ship.actualRudderDeg.toFixed(1)}°`}</small>
      </section>
    </div>
  </section>;
}
