// Builds a low-poly stealth fighter (F-22 style silhouette) as a .glb.
// glTF axes: +X = nose, +Y = up, +Z = left wing... (symmetric, so it does not matter).
const fs = require('fs');
const out = process.argv[2] || 'f22.glb';

const parts = { body: [], glass: [], dark: [] };
function tri(mat, a, b, c) { parts[mat].push([a, b, c]); }
function quad(mat, a, b, c, d) { tri(mat, a, b, c); tri(mat, a, c, d); }
// Add a closed solid from two rings (loft) helper
function loft(mat, rings, capStart = true, capEnd = true) {
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i], r1 = rings[i + 1], n = r0.length;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      quad(mat, r0[j], r0[k], r1[k], r1[j]);
    }
  }
  const cap = (r, flip) => {
    const c = r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length, s[2] + p[2] / r.length], [0, 0, 0]);
    for (let j = 0; j < r.length; j++) {
      const k = (j + 1) % r.length;
      flip ? tri(mat, c, r[k], r[j]) : tri(mat, c, r[j], r[k]);
    }
  };
  if (capStart) cap(rings[0], true);
  if (capEnd) cap(rings[rings.length - 1], false);
}
// Fuselage cross-section: faceted hexagon-ish (stealth chines)
function section(x, w, hTop, hBot, y0 = 0) {
  return [
    [x, y0 + hTop, 0],
    [x, y0 + hTop * 0.75, w * 0.55],
    [x, y0, w],
    [x, y0 - hBot * 0.8, w * 0.6],
    [x, y0 - hBot, 0],
    [x, y0 - hBot * 0.8, -w * 0.6],
    [x, y0, -w],
    [x, y0 + hTop * 0.75, -w * 0.55],
  ];
}
// Fuselage stations: x, half-width, top height, bottom height, center y
const st = [
  [9.6, 0.02, 0.02, 0.02, 0.05],
  [8.6, 0.35, 0.3, 0.25, 0.05],
  [7.0, 0.7, 0.55, 0.45, 0.05],
  [5.0, 1.1, 0.75, 0.6, 0.05],
  [3.0, 1.75, 0.8, 0.7, 0.0],
  [0.0, 2.0, 0.75, 0.7, 0.0],
  [-3.0, 1.95, 0.7, 0.65, 0.0],
  [-6.0, 1.8, 0.6, 0.55, 0.0],
  [-8.2, 1.55, 0.5, 0.45, 0.0],
  [-8.9, 1.45, 0.45, 0.4, 0.0],
];
loft('body', st.map(s => section(...s)));

// Canopy: raised bubble from x=7.2 to 3.0
const can = [
  [7.6, 0.02, 0.02],
  [6.6, 0.35, 0.35],
  [5.4, 0.5, 0.55],
  [4.2, 0.48, 0.5],
  [3.0, 0.3, 0.25],
  [2.4, 0.05, 0.05],
];
const canRings = can.map(([x, w, h]) => {
  const yb = 0.55 + (x > 5 ? (7.6 - x) * 0.05 : 0.15);
  return [[x, yb + h, 0], [x, yb + h * 0.7, w * 0.8], [x, yb, w], [x, yb, -w], [x, yb + h * 0.7, -w * 0.8]];
});
loft('glass', canRings);

// Flat plate helper (wing-like) given outline points in X/Z plane at height y, thickness t
function plate(mat, outline, y, t, tilt = null) {
  const top = outline.map(([x, z, ty = 1]) => [x, y + t * ty / 2, z]);
  const bot = outline.map(([x, z, ty = 1]) => [x, y - t * ty / 2, z]);
  const xf = tilt || (p => p);
  const T = top.map(xf), B = bot.map(xf);
  const n = outline.length;
  for (let i = 1; i < n - 1; i++) { tri(mat, T[0], T[i + 1], T[i]); tri(mat, B[0], B[i], B[i + 1]); }
  for (let i = 0; i < n; i++) { const k = (i + 1) % n; quad(mat, T[i], T[k], B[k], B[i]); }
}
// Main wings (diamond planform), both sides
for (const s of [1, -1]) {
  plate('body', [[3.2, 1.6 * s], [-4.6, 6.8 * s, 0.3], [-6.2, 6.8 * s, 0.3], [-5.0, 2.2 * s], [-6.6, 1.6 * s]].map(p => p), -0.05, 0.28);
  // Horizontal stabilizers
  plate('body', [[-6.4, 1.4 * s], [-8.7, 4.4 * s, 0.3], [-9.8, 4.4 * s, 0.3], [-9.4, 2.4 * s], [-9.1, 1.4 * s]], -0.1, 0.18);
  // Vertical tails, canted outward 28 deg
  const ca = 28 * Math.PI / 180;
  const tz = 1.55 * s;
  const tailOutline = [[-4.4, 0], [-7.2, 3.0, 0.4], [-8.4, 3.0, 0.4], [-8.6, 0]];
  plate('body', tailOutline, 0, 0.16, ([x, y, z]) => {
    // here plate makes (x, y=thickness offset, z=height); map height into tilted plane
    const h = z, off = y;
    return [x, 0.45 + h * Math.cos(ca) - off * Math.sin(ca) * s, tz + h * Math.sin(ca) * s + off * Math.cos(ca)];
  });
  // Intakes (side boxes)
  const iz = 1.95 * s;
  loft('body', [
    [[4.0, 0.35, iz], [4.0, 0.35, iz + 0.55 * s], [3.2, -0.55, iz + 0.65 * s], [4.0, -0.6, iz]],
    [[0.0, 0.45, iz - 0.2 * s], [0.0, 0.45, iz + 0.35 * s], [0.0, -0.6, iz + 0.45 * s], [0.0, -0.65, iz - 0.2 * s]],
  ].map(r => r.map(p => p)), false, true);
  // dark intake mouth
  quad('dark', [4.02, 0.3, iz + 0.05 * s], [4.02, 0.3, iz + 0.5 * s], [3.25, -0.5, iz + 0.6 * s], [4.02, -0.55, iz + 0.05 * s]);
  // Engine nozzles
  const nz = 0.75 * s;
  const nozzle = (x, w, h) => [[x, h, nz - w], [x, h, nz + w], [x, -h, nz + w], [x, -h, nz - w]];
  loft('dark', [nozzle(-8.85, 0.55, 0.38), nozzle(-9.7, 0.5, 0.3)]);
}

// ---- pack to glb (flat-shaded, non-indexed) ----
const mats = [
  { name: 'body', color: [0.42, 0.45, 0.49, 1], metal: 0.35, rough: 0.55 },
  { name: 'glass', color: [0.55, 0.42, 0.12, 1], metal: 0.9, rough: 0.15 },
  { name: 'dark', color: [0.08, 0.08, 0.09, 1], metal: 0.2, rough: 0.8 },
];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };

const bufs = [], bufferViews = [], accessors = [], primitives = [];
let offset = 0;
mats.forEach((m, mi) => {
  const tris = parts[m.name];
  const pos = new Float32Array(tris.length * 9), nor = new Float32Array(tris.length * 9);
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  tris.forEach((t, i) => {
    const n = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])));
    t.forEach((p, j) => {
      pos.set(p, i * 9 + j * 3); nor.set(n, i * 9 + j * 3);
      for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
    });
  });
  for (const [arr, isPos] of [[pos, true], [nor, false]]) {
    const b = Buffer.from(arr.buffer);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: b.length, target: 34962 });
    accessors.push({ bufferView: bufferViews.length - 1, componentType: 5126, count: arr.length / 3, type: 'VEC3', ...(isPos ? { min: mn, max: mx } : {}) });
    bufs.push(b); offset += b.length;
  }
  primitives.push({ attributes: { POSITION: accessors.length - 2, NORMAL: accessors.length - 1 }, material: mi });
});
const bin = Buffer.concat(bufs);
const gltf = {
  asset: { version: '2.0', generator: 'skyraptor make_jet' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives }],
  materials: mats.map(m => ({ name: m.name, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: m.color, metallicFactor: m.metal, roughnessFactor: m.rough } })),
  buffers: [{ byteLength: bin.length }], bufferViews, accessors,
};
let json = Buffer.from(JSON.stringify(gltf));
while (json.length % 4) json = Buffer.concat([json, Buffer.from(' ')]);
let binP = bin; while (binP.length % 4) binP = Buffer.concat([binP, Buffer.alloc(1)]);
const header = Buffer.alloc(12); header.writeUInt32LE(0x46546C67, 0); header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + binP.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binP.length, 0); bh.writeUInt32LE(0x004E4942, 4);
fs.writeFileSync(out, Buffer.concat([header, jh, json, bh, binP]));
console.log('wrote', out, Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length])));
