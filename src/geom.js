// 幾何核心：使用 Manifold (WASM) 進行穩健的實體布林運算
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export let M = null; // manifold wasm module

export async function initGeom() {
  M = await Module({ locateFile: () => wasmUrl });
  M.setup();
}

export const settings = { segments: 48 };

// ---------- 原始形體定義（局部座標：XY 置中，Z 從 0 往上） ----------
export const PRIMS = {
  box: { name: '方塊', params: { w: 20, d: 20, h: 20 } },
  roundbox: { name: '圓角方塊', params: { w: 20, d: 20, h: 20, r: 3 } },
  cylinder: { name: '圓柱', params: { r: 10, h: 20 } },
  tube: { name: '圓管', params: { ro: 10, ri: 7, h: 20 } },
  sphere: { name: '球體', params: { r: 10 } },
  hemisphere: { name: '半球', params: { r: 10 } },
  cone: { name: '圓錐', params: { r1: 10, r2: 0, h: 20 } },
  torus: { name: '圓環', params: { R: 12, r: 4 } },
  wedge: { name: '楔形', params: { w: 20, d: 20, h: 20 } },
  pyramid: { name: '角錐', params: { w: 20, d: 20, h: 20 } },
  prism: { name: '多角柱', params: { r: 10, n: 6, h: 20 } },
  star: { name: '星形', params: { ro: 12, ri: 5, n: 5, h: 5 } },
};

export const PARAM_LABELS = {
  w: '寬 (X)', d: '深 (Y)', h: '高 (Z)', r: '半徑', r1: '底半徑', r2: '頂半徑',
  ro: '外半徑', ri: '內半徑', R: '環半徑', n: '邊數', depth: '厚度', size: '字高',
  height: '高度', twist: '扭轉角度', taper: '頂面縮放', angle: '旋轉角度',
};

function seg(r) {
  return Math.max(12, Math.round(settings.segments * Math.min(2, Math.max(0.5, r / 10)) / 4) * 4);
}

function primManifold(kind, p) {
  const { Manifold, CrossSection } = M;
  switch (kind) {
    case 'box':
      return Manifold.cube([p.w, p.d, p.h], false).translate([-p.w / 2, -p.d / 2, 0]);
    case 'roundbox': {
      const r = Math.max(0.01, Math.min(p.r, p.w / 2 - 0.01, p.d / 2 - 0.01, p.h / 2 - 0.01));
      const s = M.Manifold.sphere(r, seg(r));
      const parts = [];
      for (const x of [-p.w / 2 + r, p.w / 2 - r])
        for (const y of [-p.d / 2 + r, p.d / 2 - r])
          for (const z of [r, p.h - r]) parts.push(s.translate([x, y, z]));
      const res = Manifold.hull(parts);
      parts.forEach((m) => m.delete()); s.delete();
      return res;
    }
    case 'cylinder':
      return Manifold.cylinder(p.h, p.r, p.r, seg(p.r));
    case 'tube': {
      const ri = Math.min(p.ri, p.ro - 0.01);
      const c = CrossSection.circle(p.ro, seg(p.ro)).subtract(CrossSection.circle(ri, seg(p.ro)));
      return c.extrude(p.h);
    }
    case 'sphere':
      return Manifold.sphere(p.r, seg(p.r)).translate([0, 0, p.r]);
    case 'hemisphere':
      return Manifold.sphere(p.r, seg(p.r)).trimByPlane([0, 0, 1], 0);
    case 'cone':
      return Manifold.cylinder(p.h, Math.max(p.r1, 0), Math.max(p.r2, 0), seg(Math.max(p.r1, p.r2)));
    case 'torus': {
      const r = Math.min(p.r, p.R - 0.01);
      return CrossSection.circle(r, seg(r)).translate([p.R, 0]).revolve(seg(p.R) * 2).translate([0, 0, r]);
    }
    case 'wedge': {
      const x = p.w / 2, y = p.d / 2;
      return Manifold.hull([[-x, -y, 0], [x, -y, 0], [-x, y, 0], [x, y, 0], [-x, -y, p.h], [-x, y, p.h]]);
    }
    case 'pyramid': {
      const x = p.w / 2, y = p.d / 2;
      return Manifold.hull([[-x, -y, 0], [x, -y, 0], [-x, y, 0], [x, y, 0], [0, 0, p.h]]);
    }
    case 'prism':
      return CrossSection.circle(p.r, Math.max(3, Math.round(p.n))).extrude(p.h);
    case 'star': {
      const n = Math.max(3, Math.round(p.n));
      const pts = [];
      for (let i = 0; i < n * 2; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / n;
        const r = i % 2 ? p.ri : p.ro;
        pts.push([r * Math.cos(a), r * Math.sin(a)]);
      }
      return new CrossSection([pts], 'Positive').extrude(p.h);
    }
  }
  throw new Error('未知形體 ' + kind);
}

// 由 source 產生「局部」Manifold（呼叫者負責 delete）
export function sourceManifold(src) {
  const { Manifold, CrossSection } = M;
  switch (src.type) {
    case 'prim':
      return primManifold(src.kind, src.params);
    case 'text': {
      const cs = new CrossSection(src.contours, 'Positive');
      const m = cs.extrude(src.params.depth);
      cs.delete();
      return m;
    }
    case 'extrude': {
      const cs = new CrossSection(src.contours, 'EvenOdd');
      const h = src.params.height;
      const taper = Math.max(0, src.params.taper ?? 1);
      const twist = src.params.twist || 0;
      const div = twist ? Math.max(1, Math.round(Math.abs(twist) / 10)) : 0;
      let m = cs.extrude(Math.abs(h), div, twist, [taper, taper]);
      if (h < 0) {
        const t = m.translate([0, 0, h]);
        m.delete(); m = t;
      }
      cs.delete();
      return m;
    }
    case 'revolve': {
      const cs = new CrossSection(src.contours, 'EvenOdd');
      const m0 = cs.revolve(seg(20) * 2, src.params.angle);
      const m = m0.transform(src.axisMatrix);
      cs.delete(); m0.delete();
      return m;
    }
    case 'mesh': {
      const mesh = new M.Mesh({ numProp: 3, vertProperties: src.verts, triVerts: src.tris });
      mesh.merge();
      return Manifold.ofMesh(mesh);
    }
  }
  throw new Error('未知來源 ' + src.type);
}

// ---------- 快取 ----------
const manifoldCache = new WeakMap();
const geomCache = new WeakMap();
const registry = new FinalizationRegistry((m) => { try { m.delete(); } catch (e) { /* ignore */ } });

export function getManifold(src) {
  let m = manifoldCache.get(src);
  if (!m) {
    m = sourceManifold(src);
    manifoldCache.set(src, m);
    registry.register(src, m);
  }
  return m;
}

export function manifoldToGeometry(m) {
  const mesh = m.getMesh();
  const g = new THREE.BufferGeometry();
  const np = mesh.numProp;
  let pos = mesh.vertProperties;
  if (np !== 3) {
    const n = pos.length / np;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = pos[i * np + k];
    pos = p;
  } else pos = pos.slice();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(mesh.triVerts.slice(), 1));
  return g;
}

export function getGeometry(src) {
  let g = geomCache.get(src);
  if (!g) {
    const raw = manifoldToGeometry(getManifold(src));
    const creased = toCreasedNormals(raw, Math.PI / 6);
    const edges = new THREE.EdgesGeometry(raw, 30);
    creased.computeBoundingBox();
    g = { mesh: creased, edges, raw };
    geomCache.set(src, g);
  }
  return g;
}

export function mat4(matrix) {
  return Array.from(matrix.elements);
}

// 世界座標 Manifold（呼叫者負責 delete）
export function worldManifold(src, matrix) {
  return getManifold(src).transform(mat4(matrix));
}

// 由 Manifold 建立 mesh 來源（重新置中：XY 置中、底部 Z=0），回傳 {src, offset}
export function manifoldToSource(m) {
  const mesh = m.getMesh();
  const box = m.boundingBox();
  const cx = (box.min[0] + box.max[0]) / 2;
  const cy = (box.min[1] + box.max[1]) / 2;
  const cz = box.min[2];
  const n = mesh.vertProperties.length / mesh.numProp;
  const verts = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    verts[i * 3] = mesh.vertProperties[i * mesh.numProp] - cx;
    verts[i * 3 + 1] = mesh.vertProperties[i * mesh.numProp + 1] - cy;
    verts[i * 3 + 2] = mesh.vertProperties[i * mesh.numProp + 2] - cz;
  }
  return { src: { type: 'mesh', verts, tris: new Uint32Array(mesh.triVerts) }, offset: [cx, cy, cz] };
}

// ---------- 文字：以瀏覽器字型繪製再描邊，支援中文 ----------
export function textContours(text, font, bold, sizeMM) {
  const px = 160;
  const fontStr = `${bold ? 'bold ' : ''}${px}px ${font}`;
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = fontStr;
  const lines = String(text || ' ').split('\n');
  const lineH = px * 1.25;
  const width = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 40;
  const height = Math.ceil(lineH * lines.length) + 40;
  c.width = width; c.height = height;
  ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.font = fontStr;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((l, i) => ctx.fillText(l, 20, 20 + px + i * lineH));
  const data = ctx.getImageData(0, 0, width, height).data;
  const W = width, H = height;
  const filled = (i, j) => {
    if (i < 0 || j < 0 || i >= W || j >= H) return false;
    const row = H - 1 - j;
    return data[(row * W + i) * 4 + 3] > 127;
  };
  // 邊界邊（實心在左側），以頂點為鍵串接
  const edges = new Map();
  const key = (x, y) => x * 100003 + y;
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  const add = (x0, y0, x1, y1) => {
    const k = key(x0, y0);
    let l = edges.get(k);
    if (!l) edges.set(k, (l = []));
    l.push([x0, y0, x1, y1]);
  };
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (!filled(i, j)) continue;
      if (j < minY) minY = j; if (j > maxY) maxY = j;
      if (i < minX) minX = i; if (i > maxX) maxX = i;
      if (!filled(i, j - 1)) add(i, j, i + 1, j);
      if (!filled(i + 1, j)) add(i + 1, j, i + 1, j + 1);
      if (!filled(i, j + 1)) add(i + 1, j + 1, i, j + 1);
      if (!filled(i - 1, j)) add(i, j + 1, i, j);
    }
  }
  if (!isFinite(minY)) return [];
  const loops = [];
  for (const [, list] of edges) {
    while (list.length) {
      const first = list.pop();
      const pts = [];
      let e = first;
      let guard = 0;
      while (e && guard++ < 1e7) {
        pts.push([(e[0] + e[2]) / 2, (e[1] + e[3]) / 2]); // 邊中點，平滑階梯
        const nl = edges.get(key(e[2], e[3]));
        if (!nl || !nl.length) break;
        e = nl.pop();
        if (e === first) break;
      }
      if (pts.length >= 3) loops.push(dp(pts, 0.6));
    }
  }
  const scale = sizeMM / (maxY - minY + 1);
  const ox = (minX + maxX + 1) / 2, oy = (minY + maxY + 1) / 2;
  return loops
    .filter((l) => l.length >= 3)
    .map((l) => l.map(([x, y]) => [(x - ox) * scale, (y - oy) * scale]));
}

// 封閉多邊形 Douglas-Peucker 簡化
function dp(pts, eps) {
  if (pts.length < 8) return pts;
  // 以最遠兩點切成兩段
  let far = 0, fd = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > fd) { fd = d; far = i; }
  }
  const a = dpOpen(pts.slice(0, far + 1), eps);
  const b = dpOpen(pts.slice(far).concat([pts[0]]), eps);
  return a.slice(0, -1).concat(b.slice(0, -1));
}
function dpOpen(pts, eps) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    const [x0, y0] = pts[s], [x1, y1] = pts[e];
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1e-9;
    let md = 0, mi = -1;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((pts[i][0] - x0) * dy - (pts[i][1] - y0) * dx) / len;
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps && mi > 0) {
      keep[mi] = 1;
      stack.push([s, mi], [mi, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

// ---------- 旋轉軸矩陣 ----------
// 將草圖輪廓轉成旋轉用 (r, a) 座標，並回傳把結果放回草圖平面的矩陣
export function revolvePrep(contours, axis) {
  let minX = Infinity, minY = Infinity;
  for (const c of contours) for (const [x, y] of c) { minX = Math.min(minX, x); minY = Math.min(minY, y); }
  let x0 = 0, y0 = 0, mode = 'y';
  if (axis === 'left') { x0 = minX; mode = 'y'; }
  else if (axis === 'bottom') { y0 = minY; mode = 'x'; }
  else if (axis === 'planeY') { mode = 'y'; }
  else if (axis === 'planeX') { mode = 'x'; }
  let out, m;
  if (mode === 'y') {
    out = contours.map((c) => c.map(([x, y]) => [x - x0, y]));
    // 局部 X→平面 X, 局部 Y→ -平面 Z, 局部 Z→平面 Y
    m = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0));
    m.setPosition(x0, 0, 0);
  } else {
    out = contours.map((c) => c.map(([x, y]) => [y - y0, x]));
    m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
    m.setPosition(0, y0, 0);
  }
  return { contours: out, axisMatrix: mat4(m) };
}

export function polyArea(c) {
  let a = 0;
  for (let i = 0; i < c.length; i++) {
    const [x0, y0] = c[i], [x1, y1] = c[(i + 1) % c.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}
