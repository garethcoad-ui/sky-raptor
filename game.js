// Sky Raptor: tilt-controlled jet over satellite imagery of the whole Earth.
(() => {
'use strict';
const C = Cesium;
const D2R = Math.PI / 180, R2D = 180 / Math.PI, G = 9.81;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const $ = id => document.getElementById(id);

const PLACES = [
  { n: 'New York', d: 'Up the Hudson', lat: 40.62, lon: -74.04, h: 12 },
  { n: 'Grand Canyon', d: 'Arizona', lat: 36.10, lon: -112.40, h: 80, a: 2600 },
  { n: 'Swiss Alps', d: 'Matterhorn', lat: 45.90, lon: 7.55, h: 60, a: 4900 },
  { n: 'Mount Everest', d: 'Himalayas', lat: 27.80, lon: 86.80, h: 30, a: 9300 },
  { n: 'Dubai', d: 'Palm Jumeirah', lat: 25.08, lon: 55.05, h: 50 },
  { n: 'Paris', d: 'Along the Seine', lat: 48.84, lon: 2.22, h: 70 },
  { n: 'London', d: 'Thames', lat: 51.49, lon: -0.30, h: 85 },
  { n: 'Sydney', d: 'Harbour', lat: -33.86, lon: 151.10, h: 80 },
  { n: 'Rio de Janeiro', d: 'Sugarloaf', lat: -23.02, lon: -43.30, h: 60 },
  { n: 'Tokyo', d: 'Bay and Fuji', lat: 35.55, lon: 139.85, h: 260 },
  { n: 'My location', d: 'Start above you', geo: true },
  { n: 'Surprise me', d: 'Random spot', rnd: true },
];

// ---------- Cesium setup ----------
const imagery = new C.UrlTemplateImageryProvider({
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  maximumLevel: 19,
  credit: new C.Credit('Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community'),
});

// ---------- 3D terrain: free Terrarium elevation tiles (AWS Open Data / Mapzen) ----------
const TERR_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
const TERR_MAX_Z = 14, TW = 65;
const tileCache = new Map(); // key -> Promise<Float32Array 256*256>
let inflight = 0;
function decodeTile(z, x, y) {
  const key = z + '/' + x + '/' + y;
  let pr = tileCache.get(key);
  if (pr) { tileCache.delete(key); tileCache.set(key, pr); return pr; }
  inflight++;
  pr = fetch(TERR_URL + key + '.png').then(r => { if (!r.ok) throw r.status; return r.blob(); })
    .then(b => createImageBitmap(b)).then(img => {
      const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(img, 0, 0);
      const d = cx.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) h[i] = Math.max(0, d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768);
      return h;
    }).catch(() => new Float32Array(65536)).finally(() => { inflight--; });
  tileCache.set(key, pr);
  if (tileCache.size > 400) tileCache.delete(tileCache.keys().next().value);
  return pr;
}
function bilinear(h, u, v) {
  u = clamp(u, 0, 255); v = clamp(v, 0, 255);
  const x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(255, x0 + 1), y1 = Math.min(255, y0 + 1), fx = u - x0, fy = v - y0;
  const a = h[y0 * 256 + x0], b = h[y0 * 256 + x1], c = h[y1 * 256 + x0], e = h[y1 * 256 + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
}
const terrain = new C.CustomHeightmapTerrainProvider({
  width: TW, height: TW, tilingScheme: new C.WebMercatorTilingScheme(),
  credit: new C.Credit('Terrain: Mapzen Terrain Tiles on AWS (SRTM, GMTED, ETOPO1 and others)'),
  callback: (x, y, level) => {
    if (inflight > 16) return undefined; // retry later
    const zs = Math.min(level, TERR_MAX_Z), sh = level - zs, n = 1 << sh;
    const px = x >> sh, py = y >> sh, ox = (x - px * n) / n, oy = (y - py * n) / n;
    return decodeTile(zs, px, py).then(h => {
      const out = new Float32Array(TW * TW);
      for (let j = 0; j < TW; j++) for (let i = 0; i < TW; i++)
        out[j * TW + i] = bilinear(h, (ox + i / (TW - 1) / n) * 256 - 0.5, (oy + j / (TW - 1) / n) * 256 - 0.5);
      return out;
    });
  },
});
// ground height (metres) at a lat/lon, straight from the elevation tiles
async function groundAt(latDeg, lonDeg, z = 11) {
  const n = 1 << z, la = latDeg * D2R;
  const fx = (lonDeg + 180) / 360 * n, fy = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n;
  const h = await decodeTile(z, Math.floor(fx), Math.floor(fy));
  return bilinear(h, (fx % 1) * 256, (fy % 1) * 256);
}

const viewer = new C.Viewer('globe', {
  terrainProvider: terrain,
  baseLayer: new C.ImageryLayer(imagery),
  baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
  navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false,
  infoBox: false, selectionIndicator: false, shouldAnimate: false,
  contextOptions: { webgl: { powerPreference: 'high-performance' } },
});
const scene = viewer.scene, camera = scene.camera;
scene.screenSpaceCameraController.enableInputs = false;
scene.globe.showGroundAtmosphere = true;
scene.fog.enabled = true;
scene.fog.density = 1.2e-4;
scene.globe.maximumScreenSpaceError = 2;
scene.globe.tileCacheSize = 300;
scene.globe.depthTestAgainstTerrain = true;
if (matchMedia('(pointer: coarse)').matches) scene.globe.maximumScreenSpaceError = 3;
camera.frustum.near = 1.0;
viewer.clock.shouldAnimate = false;

const labels = viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  maximumLevel: 19,
}));

const light = new C.DirectionalLight({ direction: new C.Cartesian3(0, 0, -1), intensity: 2.2 });
scene.light = light;

let jet = null;
C.Model.fromGltfAsync({ url: 'model/f22.glb', modelMatrix: C.Matrix4.IDENTITY.clone(), forwardAxis: C.Axis.X, upAxis: C.Axis.Y })
  .then(m => { jet = scene.primitives.add(m); })
  .catch(e => console.error('model load failed', e));

// ---------- State ----------
const S = {
  lon: 0, lat: 0, alt: 1200, hdg: 0, pit: 0, rol: 0, v: 250,
  thr: 0.35, running: false, crashed: false, warp: 1,
  camMode: 0, camH: 0, camP: 0,
};
const input = { roll: 0, pitch: 0, src: 'none' };
const keys = {};
let tiltOK = false, tiltNeutral = null, lastTilt = { roll: 0, ang: 45 };
let invert = false;
let place = PLACES[0];

// ---------- Menu ----------
$('places').innerHTML = PLACES.map((p, i) =>
  `<button data-i="${i}" aria-pressed="${i === 0}"><b>${p.n}</b><span>${p.d}</span></button>`).join('');
$('places').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  place = PLACES[+b.dataset.i];
  for (const x of $('places').children) x.setAttribute('aria-pressed', x === b);
});
try {
  invert = localStorage.getItem('sr_inv') === '1';
  $('optInv').checked = invert;
  if (localStorage.getItem('sr_lbl') === '0') $('optLbl').checked = false;
} catch (e) {}
$('optInv').onchange = e => { invert = e.target.checked; try { localStorage.setItem('sr_inv', invert ? '1' : '0'); } catch (x) {} };
$('optLbl').onchange = e => { labels.show = e.target.checked; try { localStorage.setItem('sr_lbl', labels.show ? '1' : '0'); } catch (x) {} };
labels.show = $('optLbl').checked;

// show the menu over a slowly spinning globe
camera.setView({ destination: C.Cartesian3.fromDegrees(-30, 25, 2.2e7) });
let menuSpin = true;

$('bGo').onclick = async () => {
  await askTiltPermission();
  try { await document.documentElement.requestFullscreen?.(); } catch (e) {}
  try { await screen.orientation?.lock?.('landscape'); } catch (e) {}
  let p = place;
  if (p.rnd) {
    const r = PLACES.filter(q => !q.geo && !q.rnd);
    p = Math.random() < 0.5 ? r[Math.floor(Math.random() * r.length)] :
      { lat: (Math.random() * 120 - 60), lon: Math.random() * 360 - 180, h: Math.random() * 360 };
  }
  if (p.geo) {
    p = await new Promise(res => {
      if (!navigator.geolocation) return res(PLACES[0]);
      navigator.geolocation.getCurrentPosition(
        g => res({ lat: g.coords.latitude, lon: g.coords.longitude, h: 0 }),
        () => res(PLACES[0]), { timeout: 8000 });
    });
  }
  $('bGo').textContent = 'LOADING…';
  let g = 0; try { g = await groundAt(p.lat, p.lon); } catch (e) {}
  $('bGo').textContent = 'FLY';
  start(p, g);
};

function start(p, g = 0) {
  Object.assign(S, { lat: p.lat * D2R, lon: p.lon * D2R, alt: Math.max(p.a || 1200, g + 900), ground: g, hdg: p.h * D2R, pit: 0, rol: 0, v: 230, thr: 0.35, crashed: false, warp: 1 });
  S.camH = S.hdg; S.camP = 0;
  S.start = p; S.startGround = g;
  // daylight over the start point: local solar noon-ish
  const now = new Date(); now.setUTCHours(0, 0, 0, 0);
  const utcH = ((12 - p.lon / 15) % 24 + 24) % 24;
  viewer.clock.currentTime = C.JulianDate.fromDate(new Date(now.getTime() + utcH * 3600e3));
  menuSpin = false;
  tiltNeutral = tiltOK ? lastTilt.ang : null;
  $('bWarp').textContent = '1×';
  setThrottleUI();
  show('menu', false); show('pause', false);
  $('hud').classList.add('on'); $('ctl').classList.add('on'); $('thr').classList.add('on');
  $('tiltDot').style.display = tiltOK ? '' : 'none';
  S.running = true;
  lastT = performance.now();
}
function show(id, on) { $(id).classList.toggle('on', on); }
function pause(title, sub) {
  S.running = false;
  $('pTitle').textContent = title; $('pSub').textContent = sub || '';
  $('bResume').textContent = S.crashed ? 'FLY AGAIN' : 'RESUME';
  show('pause', true);
}
$('bPause').onclick = () => pause('PAUSED');
$('bResume').onclick = () => { if (S.crashed) start(S.start, S.startGround); else { show('pause', false); S.running = true; lastT = performance.now(); } };
$('bMenu').onclick = () => {
  show('pause', false); show('menu', true); S.running = false;
  $('hud').classList.remove('on'); $('ctl').classList.remove('on'); $('thr').classList.remove('on');
  if (jet) jet.show = false;
  camera.setView({ destination: C.Cartesian3.fromDegrees(S.lon * R2D, S.lat * R2D, 2.2e7) });
  menuSpin = true;
};
$('bCam').onclick = () => { S.camMode = (S.camMode + 1) % 3; };
$('bWarp').onclick = () => { S.warp = S.warp === 1 ? 5 : S.warp === 5 ? 25 : 1; $('bWarp').textContent = S.warp + '×'; };
$('bCal').onclick = () => { tiltNeutral = lastTilt.ang; };
document.addEventListener('visibilitychange', () => { if (document.hidden && S.running) pause('PAUSED'); });

// ---------- Throttle ----------
function setThrottleUI() { $('thrFill').style.height = `calc(${S.thr * 100}% - 8px)`; $('thrLbl').textContent = Math.round(S.thr * 100) + '%'; }
const thrEl = $('thr');
function thrFromEvent(e) { const r = thrEl.getBoundingClientRect(); S.thr = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); setThrottleUI(); }
thrEl.addEventListener('pointerdown', e => { thrEl.setPointerCapture(e.pointerId); thrFromEvent(e); e.stopPropagation(); });
thrEl.addEventListener('pointermove', e => { if (thrEl.hasPointerCapture(e.pointerId)) thrFromEvent(e); });

// ---------- Tilt ----------
async function askTiltPermission() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      await DeviceOrientationEvent.requestPermission();
    }
  } catch (e) { console.warn('tilt permission', e); }
}
function screenAngle() {
  const a = screen.orientation?.angle ?? window.orientation ?? 0;
  return (a || 0) * D2R;
}
window.addEventListener('deviceorientation', e => {
  if (e.beta == null || e.gamma == null) return;
  const b = e.beta * D2R, g = e.gamma * D2R;
  // world "up" expressed in device coordinates
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), uz = Math.cos(b) * Math.cos(g);
  // rotate into screen coordinates (screen x right, y up)
  const a = screenAngle();
  const sx = ux * Math.cos(a) - uy * Math.sin(a);
  const sy = ux * Math.sin(a) + uy * Math.cos(a);
  lastTilt = { roll: Math.asin(clamp(-sx, -1, 1)) * R2D, ang: Math.atan2(sy, uz) * R2D };
  if (!tiltOK) { tiltOK = true; if (S.running) { tiltNeutral = lastTilt.ang; $('tiltDot').style.display = ''; } }
});
const dz = (v, z) => Math.abs(v) < z ? 0 : (v - Math.sign(v) * z);

// ---------- Touch / mouse stick fallback (when there is no tilt) ----------
let drag = null;
$('globe').addEventListener('pointerdown', e => { if (!tiltOK) drag = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; });
window.addEventListener('pointermove', e => { if (drag) { drag.dx = e.clientX - drag.x; drag.dy = e.clientY - drag.y; } });
window.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'KeyC') $('bCam').click(); if (e.code === 'KeyP' || e.code === 'Escape') S.running ? pause('PAUSED') : null; });
window.addEventListener('keyup', e => { keys[e.code] = false; });

function readInput(dt) {
  let roll = 0, pitch = 0;
  if (tiltOK && tiltNeutral != null) {
    roll = clamp(dz(lastTilt.roll, 3) / 32, -1, 1);
    pitch = clamp(dz(lastTilt.ang - tiltNeutral, 3) / 22, -1, 1);
    input.src = 'tilt';
  }
  if (drag) {
    const s = Math.min(innerWidth, innerHeight) * 0.25;
    roll = clamp(drag.dx / s, -1, 1); pitch = clamp(drag.dy / s, -1, 1);
  }
  const k = (a, b) => (keys[a] || keys[b]) ? 1 : 0;
  const kr = k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA');
  const kp = k('ArrowDown', 'KeyS') - k('ArrowUp', 'KeyW'); // down arrow = pull up
  if (kr || kp) { roll = kr; pitch = kp; }
  if (keys.ShiftLeft || keys.ShiftRight) { S.thr = clamp(S.thr + dt * 0.5, 0, 1); setThrottleUI(); }
  if (keys.ControlLeft || keys.ControlRight) { S.thr = clamp(S.thr - dt * 0.5, 0, 1); setThrottleUI(); }
  if (invert) pitch = -pitch;
  input.roll = roll; input.pitch = pitch;
  const dot = $('tiltDot').firstElementChild;
  dot.style.transform = `translate(${roll * 24}px, ${-pitch * 24}px)`;
}

// ---------- Flight model ----------
function step(dt) {
  readInput(dt);
  // bank toward the commanded angle
  const targetBank = input.roll * 70 * D2R;
  S.rol += (targetBank - S.rol) * Math.min(1, dt * 3.5);
  // pitch: positive input = nose up; less effective when banked hard
  const pull = input.pitch;
  S.pit += pull * 32 * D2R * dt * Math.cos(S.rol);
  // coordinated turn, tighter when pulling in a bank
  const turn = G * Math.tan(S.rol) / Math.max(S.v, 90) * (1 + Math.max(0, pull) * 1.6);
  S.hdg = (S.hdg + turn * dt + 2 * Math.PI) % (2 * Math.PI);
  // stall and ceiling
  if (S.v < 110) S.pit -= (110 - S.v) / 110 * 0.6 * dt;
  if (S.alt > 20000) S.pit -= 0.15 * dt;
  S.pit = clamp(S.pit, -85 * D2R, 85 * D2R);
  // speed: throttle target, gravity along the flight path
  const vT = 100 + S.thr * 600;
  S.v += ((vT - S.v) * 0.2 - G * Math.sin(S.pit) * 0.9) * dt;
  S.v = clamp(S.v, 70, 800);
  // move over the ellipsoid
  const d = S.v * dt * S.warp, R = 6378137 + S.alt;
  const cp = Math.cos(S.pit);
  S.lat += d * cp * Math.cos(S.hdg) / R;
  S.lon += d * cp * Math.sin(S.hdg) / (R * Math.max(0.01, Math.cos(S.lat)));
  S.alt += d * Math.sin(S.pit);
  if (S.lat > Math.PI / 2) { S.lat = Math.PI - S.lat; S.lon += Math.PI; S.hdg += Math.PI; }
  if (S.lat < -Math.PI / 2) { S.lat = -Math.PI - S.lat; S.lon += Math.PI; S.hdg += Math.PI; }
  S.lon = ((S.lon + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const gh = scene.globe.getHeight(C.Cartographic.fromRadians(S.lon, S.lat));
  if (gh !== undefined) S.ground = Math.max(0, gh);
  if (S.alt < S.ground + 3) { S.alt = S.ground + 3; S.crashed = true; pause('CRASHED', 'You hit the ground. Keep an eye on the altitude.'); }
}

// ---------- Rendering each frame ----------
const scratchHpr = new C.HeadingPitchRoll();
const enu = new C.Matrix4(), tmp = new C.Cartesian3(), tmp2 = new C.Cartesian3();
const CAMS = [{ d: 36, h: 7, look: 3 }, { d: 95, h: 24, look: 6 }, null];
let lastT = performance.now();
const ewa = (a, b, k) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * k; };

function frame() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (menuSpin) { camera.rotate(C.Cartesian3.UNIT_Z, -dt * 0.03); return; }
  if (S.running) step(dt);

  const pos = C.Cartesian3.fromRadians(S.lon, S.lat, S.alt);
  // model: Cesium heading 0 points the model's +X east, so subtract 90 degrees
  scratchHpr.heading = S.hdg - Math.PI / 2; scratchHpr.pitch = S.pit; scratchHpr.roll = S.rol;
  if (jet) {
    C.Transforms.headingPitchRollToFixedFrame(pos, scratchHpr, C.Ellipsoid.WGS84, C.Transforms.eastNorthUpToFixedFrame, jet.modelMatrix);
    jet.show = S.camMode !== 2;
  }
  C.Transforms.eastNorthUpToFixedFrame(pos, C.Ellipsoid.WGS84, enu);
  // sun-like light from high up behind the camera
  C.Matrix4.multiplyByPointAsVector(enu, new C.Cartesian3(-0.3 * Math.sin(S.camH) + 0.2, -0.3 * Math.cos(S.camH), -1), tmp);
  C.Cartesian3.normalize(tmp, light.direction);

  const k = Math.min(1, dt * 3);
  S.camH = ewa(S.camH, S.hdg, k);
  S.camP += (S.pit * 0.85 - S.camP) * k;
  const cam = CAMS[S.camMode];
  if (cam) {
    const ch = S.camH, cp = S.camP;
    const off = new C.Cartesian3(
      -cam.d * Math.sin(ch) * Math.cos(cp),
      -cam.d * Math.cos(ch) * Math.cos(cp),
      -cam.d * Math.sin(cp) + cam.h);
    C.Matrix4.multiplyByPoint(enu, off, tmp2);
    const cc = C.Cartographic.fromCartesian(tmp2), cg = scene.globe.getHeight(cc);
    if (cg !== undefined && cc.height < cg + 6) { cc.height = cg + 6; C.Cartographic.toCartesian(cc, C.Ellipsoid.WGS84, tmp2); }
    camera.setView({ destination: tmp2, orientation: { heading: ch, pitch: cp - Math.atan2(cam.h - cam.look, cam.d), roll: 0 } });
  } else {
    const ch = S.hdg, cp = S.pit;
    const off = new C.Cartesian3(9 * Math.sin(ch) * Math.cos(cp), 9 * Math.cos(ch) * Math.cos(cp), 9 * Math.sin(cp) + 1.2);
    C.Matrix4.multiplyByPoint(enu, off, tmp2);
    camera.setView({ destination: tmp2, orientation: { heading: ch, pitch: cp, roll: S.rol } });
  }
  hud();
}
scene.preUpdate.addEventListener(frame);

let hudT = 0;
function hud() {
  const t = performance.now(); if (t - hudT < 100) return; hudT = t;
  $('spd').firstChild.nodeValue = Math.round(S.v * 1.94384);
  $('alt').firstChild.nodeValue = Math.round(S.alt * 3.28084).toLocaleString();
  const h = Math.round(S.hdg * R2D) % 360;
  $('hdg').firstChild.nodeValue = String(h).padStart(3, '0');
  $('hdg').lastChild.textContent = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(h / 45) % 8] + (S.warp > 1 ? `  ·  WARP ${S.warp}×` : '');
  const la = S.lat * R2D, lo = S.lon * R2D;
  $('place').textContent = `${Math.abs(la).toFixed(3)}°${la >= 0 ? 'N' : 'S'}  ${Math.abs(lo).toFixed(3)}°${lo >= 0 ? 'E' : 'W'}  ·  Mach ${(S.v / 340).toFixed(2)}`;
  const agl = S.alt - (S.ground || 0);
  $('warn').style.display = (agl < 150 || (agl < 600 && S.pit < -15 * D2R)) && S.running ? 'block' : 'none';
}

// hide the loading screen once the first globe tiles are in (or after a few seconds)
let shown = false;
const hideLoad = () => { if (!shown) { shown = true; $('loading').style.display = 'none'; } };
scene.globe.tileLoadProgressEvent.addEventListener(n => { if (n === 0) hideLoad(); });
setTimeout(hideLoad, 5000);

window.__sr = { S, input, viewer, start, PLACES }; // for debugging
})();
