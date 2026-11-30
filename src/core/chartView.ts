import type { LocalPosition } from "./ecdis";

interface ChartView {
  center: LocalPosition;
  headingDeg: number;
  pixelsPerMile: number;
  width: number;
  height: number;
}

export function chartScreenToPosition(x: number, y: number, view: ChartView): LocalPosition {
  const east = (x - view.width / 2) / view.pixelsPerMile;
  const north = (view.height / 2 - y) / view.pixelsPerMile;
  const angle = view.headingDeg * Math.PI / 180;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  return {
    eastNm: view.center.eastNm + east * cos + north * sin,
    northNm: view.center.northNm - east * sin + north * cos,
  };
}
