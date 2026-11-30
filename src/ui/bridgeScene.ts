import * as T from "three";
import { TRAINING_CHART_AREAS } from "../core/ecdis";
import type { VesselState } from "../core/navigation";
import type { ShipDynamicsState } from "../core/shipDynamics";

const METRES_PER_NM = 1852;
const RAD = Math.PI / 180;

function box(parent: T.Object3D, color: number, size: [number, number, number], position: [number, number, number]) {
  const mesh = new T.Mesh(new T.BoxGeometry(...size), new T.MeshStandardMaterial({ color, roughness: 0.82 }));
  mesh.position.set(...position);
  parent.add(mesh);
}

function hull(parent: T.Object3D, length: number, beam: number, color: number, height: number) {
  const outline = new T.Shape();
  outline.moveTo(-beam / 2, length * 0.46);
  outline.lineTo(-beam / 2, -length * 0.27);
  outline.quadraticCurveTo(-beam / 2, -length * 0.40, 0, -length * 0.54);
  outline.quadraticCurveTo(beam / 2, -length * 0.40, beam / 2, -length * 0.27);
  outline.lineTo(beam / 2, length * 0.46);
  outline.closePath();
  const geometry = new T.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false });
  geometry.rotateX(Math.PI / 2);
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color }));
  mesh.position.y = height - 1;
  parent.add(mesh);
}

function merchantShip(index: number) {
  const ship = new T.Group();
  hull(ship, 134, 23, 0x792d23, 7);
  hull(ship, 132, 22, 0x273342, 10);
  box(ship, 0x5c6e72, [20, 0.4, 94], [0, 9, 2]);
  box(ship, 0xe6e6da, [19, 14, 18], [0, 16, 41]);
  box(ship, 0x294157, [20, 2, 18.5], [0, 21, 41]);
  box(ship, 0x212828, [5, 9, 5], [4, 26, 47]);
  box(ship, 0xcdd7d8, [0.8, 14, 0.8], [0, 30, 37]);
  box(ship, 0xcdd7d8, [5, 0.6, 1], [0, 36, 37]);
  for (let row = 0; row < 5; row++) {
    const k = row * 14;
    box(ship, index % 2 ? 0xa46933 : 0x9d5140, [8, 5, 12], [-5, 11.5, 22 - k]);
    box(ship, 0x466570, [8, 8, 12], [5, 13, 22 - k]);
  }
  return ship;
}

const seaMaterial = () => new T.ShaderMaterial({
  uniforms: { clock: { value: 0 }, visibilityM: { value: 22224 } },
  vertexShader: `
    varying vec3 world;
    void main() {
      world = (modelMatrix * vec4(position, 1.)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
    }`,
  fragmentShader: `
    varying vec3 world;
    uniform float clock;
    uniform float visibilityM;
    void main() {
      vec2 p = world.xz;
      float dist = length(world - cameraPosition);
      float waves = sin(p.x * .17 + p.y * .27 + clock * 1.15) * .4
        + sin(p.x * -.32 + p.y * .52 - clock) * .35
        + sin(p.x * .34 - p.y * .23 + clock * .56) * .25;
      float detail = 1. - smoothstep(190., 1500., dist);
      vec3 sea = mix(vec3(.043, .18, .23), vec3(.19, .38, .45), .4 + waves * detail * .32);
      float fog = 1. - exp(-dist * 2.2 / visibilityM);
      gl_FragColor = vec4(mix(sea, vec3(.62, .74, .78), fog), 1.);
    }`,
});

export function createBridgeScene(host: HTMLDivElement) {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.setAttribute("aria-label", "Трёхмерный вид на море и суда с ходового мостика");
  host.append(renderer.domElement);

  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0xa1bcc6, 0.0001);
  const camera = new T.PerspectiveCamera(45, 1, 0.1, 55000);
  scene.add(new T.HemisphereLight(0xdfefff, 0x536478, 2.4));
  const sun = new T.DirectionalLight(0xffeed3, 1.65);
  sun.position.set(-200, 400, -300);
  scene.add(sun);

  const sky = new T.Mesh(new T.SphereGeometry(46000, 28, 12), new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 dir;
      void main() {
        dir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        vec3 sky = mix(vec3(.62, .74, .78), vec3(.25, .49, .70), smoothstep(0., .65, d.y));
        float cloud = sin(d.x * 21. + d.y * 51.) * sin(d.z * 23.) + sin(d.z * 49. - d.y * 38.) * .3;
        sky = mix(sky, vec3(.88, .90, .91), smoothstep(.30, .80, cloud) * smoothstep(.02, .32, d.y) * .38);
        gl_FragColor = vec4(sky, 1.);
      }`,
  }));
  scene.add(sky);

  const waterMaterial = seaMaterial();
  const water = new T.Mesh(new T.PlaneGeometry(88000, 88000), waterMaterial);
  water.rotation.x = -Math.PI / 2;
  scene.add(water);

  const own = new T.Group();
  hull(own, 164, 28, 0x364a50, 9);
  box(own, 0x384f52, [26, 0.5, 93], [0, 8.2, -34]);
  box(own, 0xc1cfca, [0.45, 0.45, 78], [-12.8, 10, -38]);
  box(own, 0xc1cfca, [0.45, 0.45, 78], [12.8, 10, -38]);
  box(own, 0xa84932, [2.7, 6, 2.7], [0, 11, -72]);
  for (const z of [6, -14, -34, -54]) {
    box(own, 0x71898a, [17, 0.38, 12], [0, 8.65, z]);
    box(own, 0x4d6568, [16.7, 0.65, 0.4], [0, 8.86, z - 5.9]);
  }
  box(own, 0xa4adb0, [0.55, 9, 0.55], [0, 12.3, -69]);
  box(own, 0xbcc1c0, [6.2, 0.35, 0.35], [0, 15.2, -69]);
  const cabin = new T.Group();
  box(cabin, 0x2b3b43, [22, 1, 0.55], [0, 0.7, -4.8]);
  box(cabin, 0x1d3038, [22, 2, 2.7], [0, -1.45, -3.7]);
  box(cabin, 0x253741, [22, 1, 2.5], [0, 4.12, -4.8]);
  for (const x of [-9, -4, 4, 9]) box(cabin, 0x243641, [0.25, 3.15, 0.35], [x, 2.1, -4.8]);
  cabin.position.set(0, 17, 33);
  own.add(cabin);
  scene.add(own);

  const shore = new T.Group();
  for (const area of TRAINING_CHART_AREAS) {
    if (area.kind !== "land") continue;
    const outline = new T.Shape();
    for (const [index, point] of area.polygon.entries()) {
      const x = point.eastNm * METRES_PER_NM;
      const y = -point.northNm * METRES_PER_NM;
      if (index === 0) outline.moveTo(x, y);
      else outline.lineTo(x, y);
    }
    const geometry = new T.ExtrudeGeometry(outline, { depth: 34, bevelEnabled: false });
    geometry.rotateX(Math.PI / 2);
    const island = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: 0x647658, roughness: 1 }));
    island.position.y = 34;
    shore.add(island);
  }
  scene.add(shore);

  const contacts: T.Group[] = [];
  function render(ship: ShipDynamicsState, targets: VesselState[], lookDeg: number, zoom: number, visibilityNm: number) {
    while (contacts.length < targets.length) {
      const contact = merchantShip(contacts.length);
      contacts.push(contact);
      scene.add(contact);
    }
    const heading = ship.headingDeg * RAD;
    const look = (ship.headingDeg + lookDeg) * RAD;
    const eyeHeight = 20.0;
    own.rotation.y = -heading;
    camera.position.set(-Math.sin(heading) * 33, eyeHeight, Math.cos(heading) * 33);
    camera.lookAt(camera.position.x + Math.sin(look) * 1000, eyeHeight - 43, camera.position.z - Math.cos(look) * 1000);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    sky.position.copy(camera.position);
    shore.position.set(-ship.eastNm * METRES_PER_NM, 0, ship.northNm * METRES_PER_NM);
    waterMaterial.uniforms.clock.value = ship.elapsedSeconds;
    waterMaterial.uniforms.visibilityM.value = Math.max(0.25, visibilityNm) * METRES_PER_NM;
    (scene.fog as T.FogExp2).density = 1.65 / waterMaterial.uniforms.visibilityM.value;
    cabin.visible = Math.abs(lookDeg) < 46 && zoom === 1;
    for (const [index, contact] of contacts.entries()) {
      const target = targets[index];
      contact.visible = Boolean(target);
      if (!target) continue;
      contact.position.set((target.xNm - ship.eastNm) * METRES_PER_NM, 0, -(target.yNm - ship.northNm) * METRES_PER_NM);
      contact.rotation.y = -target.courseDeg * RAD;
    }
    renderer.render(scene, camera);
  }

  return {
    render,
    resize(width: number, height: number) {
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    },
    destroy() {
      scene.traverse((object) => {
        if (!(object instanceof T.Mesh)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      });
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
