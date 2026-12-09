// 互動工具：選取、放置形體、草圖、量測、推拉、工作平面
import * as THREE from 'three';
import { getGeometry, M, PRIMS, PARAM_LABELS, textContours } from './geom.js';
import { NumHud, isNumKey } from './hud.js';

const tmp = new THREE.Vector3();

export function frameFromNormal(point, normal) {
  const z = normal.clone().normalize();
  let x = new THREE.Vector3(1, 0, 0).projectOnPlane(z);
  if (x.lengthSq() < 1e-6) x = new THREE.Vector3(0, 1, 0).projectOnPlane(z);
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(point);
}

function snapScalar(v, s) { return s ? Math.round(v / s) * s : v; }

// 實體表面座標系：軸向對齊的面會把原點吸附到格點
export function snappedFaceFrame(hit, s) {
  const p = hit.point.clone();
  const n = hit.normal;
  const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
  const dom = ax.indexOf(Math.max(...ax));
  if (ax[dom] > 0.999) for (let k = 0; k < 3; k++) if (k !== dom) p.setComponent(k, snapScalar(p.getComponent(k), s));
  return frameFromNormal(p, n);
}

export class Tools {
  constructor(app) {
    this.app = app;
    this.vp = app.vp; this.doc = app.doc; this.ops = app.ops; this.ui = app.ui;
    this.tool = null;
    this.hud = new NumHud(this.vp.container);
    const el = this.vp.renderer.domElement;
    let down = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      if (this.vp.tc.axis) return; // 正在操作把手
      down = { x: ev.clientX, y: ev.clientY };
    });
    el.addEventListener('pointerup', (ev) => {
      if (ev.button !== 0 || !down) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 4;
      down = null;
      if (!moved) this.tool?.click?.(ev);
    });
    el.addEventListener('pointermove', (ev) => this.tool?.move?.(ev));
    el.addEventListener('dblclick', (ev) => this.tool?.dblclick?.(ev));
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  set(tool) {
    this.tool?.end?.();
    this.hud.close();
    this.vp.overlay.clear();
    this.tool = tool;
    this.vp.gizmoSuspended = !!tool?.suspendGizmo;
    this.vp.attachGizmo();
    this.ui.hint(tool?.hint || '');
    this.ui.setActiveTool(tool?.id || 'select');
    tool?.start?.();
  }
  select() { this.set(new SelectTool(this)); }
  key(ev) { return this.tool?.key?.(ev); }

  // 在平面上取點並吸附格點：回傳 {world, local(2D), matrix}
  planePoint(ev, matrix) {
    const p = this.vp.pickPlane(ev, matrix);
    if (!p) return null;
    const inv = matrix.clone().invert();
    const l = p.clone().applyMatrix4(inv);
    const s = this.vp.snap;
    l.x = snapScalar(l.x, s); l.y = snapScalar(l.y, s); l.z = 0;
    return { world: l.clone().applyMatrix4(matrix), local: new THREE.Vector2(l.x, l.y), matrix };
  }
  // 放置座標系：滑鼠在實體表面上就貼齊該面，否則落在工作平面
  placeFrame(ev, exclude) {
    const hit = this.vp.pick(ev, { sketches: false, exclude });
    if (hit && hit.normal) return { matrix: snappedFaceFrame(hit, this.vp.snap), hit };
    const pp = this.planePoint(ev, this.vp.wpMatrix);
    if (!pp) return null;
    const m = this.vp.wpMatrix.clone().setPosition(pp.world);
    return { matrix: m, hit: null };
  }
}

// ---------------- 選取 ----------------
class SelectTool {
  constructor(t) { this.t = t; this.id = 'select'; this.hint = '點選物件（Shift 多選）・拖曳物件可移動・拖曳箭頭移動、拖曳圓環旋轉・左鍵拖曳空白處框選・右鍵旋轉視角・中鍵平移・滾輪縮放'; }
  click(ev) {
    const { doc, vp } = this.t;
    const hit = vp.pick(ev);
    if (!hit) { if (!ev.shiftKey) doc.select([]); return; }
    const ids = this.t.app.expandGroup([hit.item.id]);
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
      const s = doc.selection.includes(hit.item.id) ? doc.selection.filter((x) => !ids.includes(x)) : [...new Set([...doc.selection, ...ids])];
      doc.select(s);
    } else doc.select(ids);
  }
  dblclick(ev) {
    const hit = this.t.vp.pick(ev);
    if (hit) this.t.vp.fit([hit.item]);
  }
}

// ---------------- 放置形體 / 文字 ----------------
export class PlaceTool {
  constructor(t, kind, params, textParams) {
    this.t = t; this.kind = kind; this.params = { ...(kind === 'text' ? {} : PRIMS[kind].params), ...params }; this.textParams = textParams;
    this.id = 'prim-' + kind;
    this.suspendGizmo = true;
    this.hint = '移動滑鼠選擇位置（可放在其他物件表面上），左鍵放置・直接打數字可輸入尺寸與位置，Enter 放置・Esc 取消';
  }
  makeSrc() {
    if (this.kind === 'text') {
      if (!this.contours) this.contours = textContours(this.textParams.text, this.textParams.font, this.textParams.bold, this.textParams.size);
      return { type: 'text', params: this.textParams, contours: this.contours };
    }
    return { type: 'prim', kind: this.kind, params: { ...this.params } };
  }
  start() {
    this.ghost = new THREE.Mesh(getGeometry(this.makeSrc()).mesh, new THREE.MeshStandardMaterial({ color: 0x66aaff, transparent: true, opacity: 0.55 }));
    this.ghost.matrixAutoUpdate = false;
    this.ghost.visible = false;
    this.ghost.raycast = () => {};
    this.t.vp.overlay.add(this.ghost);
    const fields = [];
    if (this.kind !== 'text') for (const [k, v] of Object.entries(this.params)) fields.push({ key: k, label: PARAM_LABELS[k] || k, value: v, unit: k === 'n' ? '' : 'mm' });
    fields.push({ key: 'x', label: '位置 X', value: '', unit: 'mm' }, { key: 'y', label: '位置 Y', value: '', unit: 'mm' });
    this.t.hud.open(fields, {
      tip: '直接打數字・Tab 換欄・Enter 放置',
      input: (v) => this.onInput(v),
      enter: (v) => this.place(v),
      cancel: () => this.t.select(),
    }, { title: '放置 ' + (this.kind === 'text' ? '文字' : PRIMS[this.kind].name), fixed: { x: 12, y: 12 } });
  }
  onInput(v) {
    if (this.kind === 'text') return this.updateFromTyped(v);
    let changed = false;
    for (const k of Object.keys(this.params)) {
      if (v[k] !== null && v[k] > 0 && v[k] !== this.params[k]) { this.params[k] = k === 'n' ? Math.max(3, Math.round(v[k])) : v[k]; changed = true; }
    }
    if (changed) {
      try { this.ghost.geometry = getGeometry(this.makeSrc()).mesh; } catch (e) { /* 參數暫時無效 */ }
    }
    this.updateFromTyped(v);
  }
  typedFrame(v) {
    if (v.x === null && v.y === null) return null;
    const wp = this.t.vp.wpMatrix;
    const x = v.x ?? v._x ?? 0, y = v.y ?? v._y ?? 0;
    return wp.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, 0));
  }
  updateFromTyped(v) {
    const f = this.typedFrame(v);
    if (!f) return;
    this.ghost.visible = true;
    this.ghost.matrix.copy(f); this.ghost.matrixWorldNeedsUpdate = true;
    this.frame = f;
  }
  move(ev) {
    const v = this.t.hud.values();
    if (v.x !== null || v.y !== null) return; // 已輸入位置：不跟隨滑鼠
    const f = this.t.placeFrame(ev);
    if (!f) return;
    this.ghost.visible = true;
    this.ghost.matrix.copy(f.matrix);
    this.ghost.matrixWorldNeedsUpdate = true;
    this.frame = f.matrix;
    if (!f.hit) {
      const l = new THREE.Vector3().setFromMatrixPosition(f.matrix).applyMatrix4(this.t.vp.wpMatrix.clone().invert());
      this.t.hud.live({ x: l.x, y: l.y });
    }
  }
  place(v) {
    const f = this.typedFrame(v) || this.frame || this.t.vp.wpMatrix.clone();
    if (this.kind === 'text') {
      this.t.doc.add({
        kind: 'body', name: this.t.doc.autoName('文字'), color: '#e0603c', hole: false,
        src: this.makeSrc(), matrix: f.toArray(),
      });
      this.t.doc.commit();
    } else this.t.ops.addPrim(this.kind, f, this.params);
    this.t.select();
  }
  click(ev) {
    this.move(ev);
    if (!this.frame) return;
    const keep = ev.shiftKey;
    this.place({ x: null, y: null });
    if (keep) this.t.set(new PlaceTool(this.t, this.kind, this.params, this.textParams));
  }
  key(ev) {
    if (ev.key === 'Escape') { this.t.select(); return true; }
    if (isNumKey(ev)) return this.t.hud.typeChar(ev.key);
    if (ev.key === 'Enter') { this.place(this.t.hud.values()); return true; }
  }
}

// ---------------- 草圖 ----------------
export const SKETCH_TYPES = {
  rect: '矩形', circle: '圓形', ellipse: '橢圓', polygon: '正多邊形', polyline: '多段線', spline: '雲形線（曲線）', slot: '長槽孔',
};

export function sketchContours(shape) {
  const seg = 64;
  switch (shape.type) {
    case 'rect': {
      const { x0, y0, x1, y1 } = shape;
      return [[[Math.min(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.max(y0, y1)], [Math.min(x0, x1), Math.max(y0, y1)]]];
    }
    case 'circle': case 'polygon': {
      const n = shape.type === 'circle' ? seg : Math.max(3, Math.round(shape.n));
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (shape.type === 'polygon' ? Math.PI / 2 : 0) + (i / n) * Math.PI * 2;
        pts.push([shape.cx + shape.r * Math.cos(a), shape.cy + shape.r * Math.sin(a)]);
      }
      return [pts];
    }
    case 'ellipse': {
      const cx = (shape.x0 + shape.x1) / 2, cy = (shape.y0 + shape.y1) / 2;
      const rx = Math.abs(shape.x1 - shape.x0) / 2, ry = Math.abs(shape.y1 - shape.y0) / 2;
      const pts = [];
      for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
      return [pts];
    }
    case 'slot': {
      const { x0, y0, x1, y1, w } = shape;
      const r = w / 2, a = Math.atan2(y1 - y0, x1 - x0);
      const pts = [];
      const h = seg / 2;
      for (let i = 0; i <= h; i++) { const t = a - Math.PI / 2 + (i / h) * Math.PI; pts.push([x1 + r * Math.cos(t), y1 + r * Math.sin(t)]); }
      for (let i = 0; i <= h; i++) { const t = a + Math.PI / 2 + (i / h) * Math.PI; pts.push([x0 + r * Math.cos(t), y0 + r * Math.sin(t)]); }
      return [pts];
    }
    case 'free':
      return shape.contours;
    case 'polyline':
      return [fixCCW(shape.pts.map((p) => [p[0], p[1]]))];
    case 'spline': {
      const curve = new THREE.CatmullRomCurve3(shape.pts.map((p) => new THREE.Vector3(p[0], p[1], 0)), true, 'centripetal');
      return [fixCCW(curve.getSpacedPoints(Math.max(32, shape.pts.length * 16)).slice(0, -1).map((v) => [v.x, v.y]))];
    }
  }
  return [];
}
function fixCCW(c) {
  let a = 0;
  for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a < 0 ? c.reverse() : c;
}

export class SketchTool {
  constructor(t, type, opts = {}) {
    this.t = t; this.type = type; this.opts = opts;
    this.id = 'sketch-' + type;
    this.suspendGizmo = true;
    this.pts = [];
    this.matrix = null;
    const multi = type === 'polyline' || type === 'spline';
    this.hint = multi
      ? `${SKETCH_TYPES[type]}：依序點選各點，點回起點或按 Enter／雙擊完成・Backspace 刪除上一點・Esc 取消`
      : `${SKETCH_TYPES[type]}：點選第一點${type === 'circle' || type === 'polygon' ? '（圓心）' : ''}，再點第二點完成・可在實體表面上直接畫・Esc 結束`;
  }
  start() {
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.t.vp.overlay.add(this.group);
    this.cursor = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff6d00, depthTest: false }));
    this.cursor.renderOrder = 10;
    this.t.vp.overlay.add(this.cursor);
    this.labelObj = this.t.vp.label('', new THREE.Vector3(), 'tag dim');
    this.t.vp.overlay.add(this.labelObj);
    this.openHud();
  }
  get multi() { return this.type === 'polyline' || this.type === 'spline'; }
  // 依目前階段開啟數值輸入框
  openHud() {
    let fields, title;
    if (!this.pts.length) {
      title = this.multi ? '起點' : (this.type === 'circle' || this.type === 'polygon' ? '圓心' : '第一點');
      fields = [{ key: 'x', label: 'X', unit: 'mm' }, { key: 'y', label: 'Y', unit: 'mm' }];
    } else if (this.type === 'rect' || this.type === 'ellipse') {
      title = '尺寸'; fields = [{ key: 'w', label: '寬', unit: 'mm' }, { key: 'h', label: '高', unit: 'mm' }];
    } else if (this.type === 'circle' || this.type === 'polygon') {
      title = '大小'; fields = [{ key: 'r', label: '半徑', unit: 'mm' }];
    } else {
      title = this.multi ? `下一段（第 ${this.pts.length} 點之後）` : '長度';
      fields = [{ key: 'L', label: '長度', unit: 'mm' }, { key: 'ang', label: '角度', unit: '°' }];
    }
    this.t.hud.open(fields, {
      tip: this.multi && this.pts.length >= 3 ? 'Enter 加入此點・空白時 Enter 完成' : '直接打數字・Tab 換欄・Enter 確定',
      input: () => this.preview(),
      enter: (v) => this.enterTyped(v),
      cancel: () => this.key({ key: 'Escape' }),
    }, { title });
    if (this.lastEv) this.t.hud.at(this.lastEv.clientX, this.lastEv.clientY);
  }
  // 結合游標與鍵盤輸入，算出目前的點
  eff() {
    const cur = this.cur || new THREE.Vector2();
    const v = this.t.hud.values();
    if (!this.pts.length) return new THREE.Vector2(v.x ?? cur.x, v.y ?? cur.y);
    const a = new THREE.Vector2(...this.pts[this.pts.length - 1]);
    const d = cur.clone().sub(a);
    if (this.type === 'rect' || this.type === 'ellipse') {
      const w = v.w ?? Math.abs(d.x), h = v.h ?? Math.abs(d.y);
      return new THREE.Vector2(a.x + (d.x < 0 ? -w : w), a.y + (d.y < 0 ? -h : h));
    }
    let ang = Math.atan2(d.y, d.x);
    if (d.lengthSq() < 1e-9) ang = 0;
    if (this.type === 'circle' || this.type === 'polygon') {
      const r = v.r ?? d.length();
      return new THREE.Vector2(a.x + r * Math.cos(ang), a.y + r * Math.sin(ang));
    }
    const L = v.L ?? d.length();
    if (v.ang !== null) ang = THREE.MathUtils.degToRad(v.ang);
    return new THREE.Vector2(a.x + L * Math.cos(ang), a.y + L * Math.sin(ang));
  }
  liveHud() {
    const cur = this.cur;
    if (!cur) return;
    if (!this.pts.length) return this.t.hud.live({ x: cur.x, y: cur.y });
    const a = new THREE.Vector2(...this.pts[this.pts.length - 1]);
    const d = cur.clone().sub(a);
    this.t.hud.live({ w: Math.abs(d.x), h: Math.abs(d.y), r: d.length(), L: d.length(), ang: THREE.MathUtils.radToDeg(Math.atan2(d.y, d.x)) });
  }
  enterTyped(v) {
    if (!this.matrix) this.matrix = this.t.vp.wpMatrix.clone();
    const typed = this.t.hud.anyDirty();
    if (this.multi && this.pts.length >= 3 && !typed) return this.finish();
    if (!this.cur && !typed) return;
    this.addPoint(this.eff());
  }
  addPoint(p) {
    if (this.multi) {
      const last = this.pts[this.pts.length - 1];
      if (!last || Math.hypot(last[0] - p.x, last[1] - p.y) > 1e-6) this.pts.push([p.x, p.y]);
      this.openHud();
      this.preview();
      return;
    }
    if (!this.pts.length) { this.pts.push([p.x, p.y]); this.openHud(); this.preview(); return; }
    const a = new THREE.Vector2(...this.pts[0]);
    if (a.distanceTo(p) < 1e-6) return;
    this.commit(this.shapeFrom(a, p));
  }
  end() { this.labelObj?.removeFromParent(); this.labelObj?.element.remove(); }
  choosePlane(ev) {
    const hit = this.t.vp.pick(ev);
    if (hit?.item.kind === 'sketch') return new THREE.Matrix4().fromArray(hit.item.matrix);
    if (hit?.normal) return snappedFaceFrame(hit, this.t.vp.snap);
    return this.t.vp.wpMatrix.clone();
  }
  point(ev) {
    const m = this.matrix || this.choosePlane(ev);
    const p = this.t.planePoint(ev, m);
    if (!p) return null;
    p.matrix = m;
    return p;
  }
  move(ev) {
    this.lastEv = ev;
    const p = this.point(ev);
    if (!p) return;
    this.cursor.position.copy(p.world);
    this.cur = p.local;
    if (!this.matrix) this.hoverMatrix = p.matrix;
    this.t.hud.at(ev.clientX, ev.clientY);
    this.liveHud();
    this.preview();
  }
  shapeFrom(a, b) {
    const s = this.t.vp.snap;
    switch (this.type) {
      case 'rect': case 'ellipse': return { type: this.type, x0: a.x, y0: a.y, x1: b.x, y1: b.y };
      case 'circle': return { type: 'circle', cx: a.x, cy: a.y, r: Math.max(s || 0.5, a.distanceTo(b)) };
      case 'polygon': return { type: 'polygon', cx: a.x, cy: a.y, r: Math.max(s || 0.5, a.distanceTo(b)), n: this.opts.sides || 6 };
      case 'slot': return { type: 'slot', x0: a.x, y0: a.y, x1: b.x, y1: b.y, w: this.opts.width || 6 };
    }
  }
  dimText(a, b) {
    const f = (v) => +v.toFixed(2);
    switch (this.type) {
      case 'rect': case 'ellipse': return `${f(Math.abs(b.x - a.x))} × ${f(Math.abs(b.y - a.y))} mm`;
      case 'circle': case 'polygon': return `R ${f(a.distanceTo(b))}  (直徑 ${f(a.distanceTo(b) * 2)}) mm`;
      default: return `${f(a.distanceTo(b))} mm`;
    }
  }
  preview() {
    const g = this.group;
    g.clear();
    if (!this.matrix || (!this.cur && !this.t.hud.anyDirty())) { this.labelObj.element.style.display = 'none'; return; }
    g.matrix.copy(this.matrix); g.matrixWorldNeedsUpdate = true;
    let contours = [], open = null;
    const multi = this.multi;
    const cur = this.eff();
    if (multi) {
      const pts = [...this.pts, [cur.x, cur.y]];
      if (pts.length >= 3) contours = sketchContours({ type: this.type, pts });
      else open = pts;
    } else if (this.pts.length) {
      const a = new THREE.Vector2(...this.pts[0]);
      contours = sketchContours(this.shapeFrom(a, cur));
    }
    const mat = new THREE.LineBasicMaterial({ color: 0xff6d00, depthTest: false });
    for (const c of contours) {
      const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(c.map(([x, y]) => new THREE.Vector3(x, y, 0.1))), mat);
      l.renderOrder = 9; g.add(l);
    }
    if (open) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(open.map(([x, y]) => new THREE.Vector3(x, y, 0.1))), mat);
      l.renderOrder = 9; g.add(l);
    }
    for (const p of this.pts) {
      const d = new THREE.Mesh(new THREE.CircleGeometry(0.7, 12), new THREE.MeshBasicMaterial({ color: 0xd84315, depthTest: false }));
      d.position.set(p[0], p[1], 0.2); d.renderOrder = 10; g.add(d);
    }
    // 尺寸標籤
    if (this.pts.length) {
      const last = new THREE.Vector2(...this.pts[multi ? this.pts.length - 1 : 0]);
      this.labelObj.element.textContent = this.dimText(last, cur);
      this.labelObj.element.style.display = '';
      this.labelObj.position.set(cur.x, cur.y, 0).applyMatrix4(this.matrix);
    }
  }
  click(ev) {
    const p = this.point(ev);
    if (!p) return;
    if (!this.matrix) this.matrix = p.matrix;
    this.cur = p.local;
    if (this.multi && this.pts.length >= 3) {
      const f = new THREE.Vector2(...this.pts[0]);
      if (f.distanceTo(p.local) < Math.max(1, this.t.vp.snap)) return this.finish();
    }
    // 若有打數字，以數字為準；否則用點選位置
    this.addPoint(this.t.hud.anyDirty() ? this.eff() : p.local);
  }
  dblclick() { if (this.pts.length >= 3) this.finish(); }
  finish() {
    if (this.pts.length < 3) return this.t.ui.toast('至少需要 3 個點');
    this.commit({ type: this.type, pts: this.pts.slice() });
  }
  commit(shape) {
    const contours = sketchContours(shape);
    const { doc } = this.t;
    doc.add({ kind: 'sketch', name: doc.autoName('草圖'), shape, contours, matrix: this.matrix.toArray() });
    doc.commit();
    // 保持在同一平面上繼續畫
    this.pts = [];
    this.group.clear();
    this.labelObj.element.style.display = 'none';
    this.openHud();
  }
  key(ev) {
    if (ev.key === 'Escape') {
      if (this.pts.length) { this.pts = []; this.openHud(); this.preview(); }
      else this.t.select();
      return true;
    }
    if (isNumKey(ev)) return this.t.hud.typeChar(ev.key);
    if (ev.key === 'Enter') { this.enterTyped(this.t.hud.values()); return true; }
    if (ev.key === 'Backspace' && this.pts.length) { this.pts.pop(); this.openHud(); this.preview(); return true; }
  }
}

// ---------------- 量測 ----------------
export class MeasureTool {
  constructor(t) {
    this.t = t; this.id = 'measure'; this.suspendGizmo = true;
    this.hint = '量測：點選兩點量距離（靠近頂點會自動吸附）・Esc 結束';
    this.a = null;
  }
  start() {
    this.cursor = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), new THREE.MeshBasicMaterial({ color: 0xd50000, depthTest: false }));
    this.cursor.renderOrder = 10;
    this.t.vp.overlay.add(this.cursor);
  }
  end() { this.t.vp.overlay.traverse((o) => o.isCSS2DObject && o.element.remove()); }
  pt(ev) {
    const vp = this.t.vp;
    const hit = vp.pick(ev);
    if (hit) {
      const p = hit.point;
      if (hit.face) {
        const pos = hit.object.geometry.attributes.position;
        const tol = vp.camera.position.distanceTo(p) * 0.02;
        let best = null, bd = tol;
        for (const k of ['a', 'b', 'c']) {
          const v = new THREE.Vector3().fromBufferAttribute(pos, hit.face[k]).applyMatrix4(hit.object.matrixWorld);
          const d = v.distanceTo(p);
          if (d < bd) { bd = d; best = v; }
        }
        if (best) return best;
      }
      return p;
    }
    return this.t.planePoint(ev, vp.wpMatrix)?.world || null;
  }
  move(ev) { const p = this.pt(ev); if (p) this.cursor.position.copy(p); }
  click(ev) {
    const p = this.pt(ev);
    if (!p) return;
    const vp = this.t.vp;
    if (!this.a) {
      this.a = p.clone();
      const dot = this.cursor.clone(); dot.position.copy(p); vp.overlay.add(dot);
      return;
    }
    const a = this.a, b = p;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0xd50000, depthTest: false }));
    line.renderOrder = 9;
    const dot = this.cursor.clone(); dot.position.copy(p);
    const d = b.clone().sub(a);
    const f = (v) => +v.toFixed(2);
    const lab = vp.label(`${f(d.length())} mm\nΔX ${f(Math.abs(d.x))}  ΔY ${f(Math.abs(d.y))}  ΔZ ${f(Math.abs(d.z))}`, a.clone().add(b).multiplyScalar(0.5), 'tag measure');
    vp.overlay.add(line, dot, lab);
    this.a = null;
  }
  key(ev) { if (ev.key === 'Escape') { this.t.select(); return true; } }
}

// ---------------- 推拉面 ----------------
export function planarRegion(item, rec, faceIndex) {
  const raw = rec.geomRaw;
  const pos = raw.attributes.position, idx = raw.index.array;
  const mw = new THREE.Matrix4().fromArray(item.matrix);
  const nT = idx.length / 3;
  const W = (i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mw);
  const triN = (t) => {
    const a = W(idx[t * 3]), b = W(idx[t * 3 + 1]), c = W(idx[t * 3 + 2]);
    return new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
  };
  const n0 = triN(faceIndex);
  const p0 = W(idx[faceIndex * 3]);
  // 邊相鄰表
  const edgeMap = new Map();
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
    const u = idx[t * 3 + k], v = idx[t * 3 + ((k + 1) % 3)];
    const key = u < v ? u + ',' + v : v + ',' + u;
    let l = edgeMap.get(key); if (!l) edgeMap.set(key, (l = [])); l.push(t);
  }
  const box = new THREE.Box3().setFromBufferAttribute(pos);
  const tol = Math.max(1e-4, box.getSize(tmp).length() * 1e-5);
  const inRegion = new Set([faceIndex]);
  const stack = [faceIndex];
  while (stack.length) {
    const t = stack.pop();
    for (let k = 0; k < 3; k++) {
      const u = idx[t * 3 + k], v = idx[t * 3 + ((k + 1) % 3)];
      for (const o of edgeMap.get(u < v ? u + ',' + v : v + ',' + u) || []) {
        if (inRegion.has(o)) continue;
        const n = triN(o);
        if (n.dot(n0) < 0.99999) continue;
        if (Math.abs(n0.dot(W(idx[o * 3]).sub(p0))) > tol) continue;
        inRegion.add(o); stack.push(o);
      }
    }
  }
  const frame = frameFromNormal(p0, n0);
  const inv = frame.clone().invert();
  const tris = [];
  const world = [];
  for (const t of inRegion) {
    const pts = [0, 1, 2].map((k) => W(idx[t * 3 + k]));
    world.push(...pts);
    const l = pts.map((p) => p.clone().applyMatrix4(inv));
    tris.push(l.map((p) => [p.x, p.y]));
  }
  const cs = M.CrossSection.union(tris.map((t) => new M.CrossSection([t], 'Positive')));
  const contours = cs.toPolygons();
  cs.delete();
  return { contours, matrix: frame, world, normal: n0 };
}

export class PressPullTool {
  constructor(t) {
    this.t = t; this.id = 'presspull'; this.suspendGizmo = true;
    this.hint = '推拉：將滑鼠移到實體的平面上，點一下後輸入距離（正值往外長、負值往內挖）・Esc 結束';
  }
  start() {
    this.hl = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffa000, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthTest: false }));
    this.hl.renderOrder = 8;
    this.t.vp.overlay.add(this.hl);
    this.cache = new Map();
  }
  region(ev) {
    const hit = this.t.vp.pick(ev, { sketches: false });
    if (!hit || hit.item.kind !== 'body') return null;
    const key = hit.item.id + ':' + hit.faceIndex;
    let r = this.cache.get(key);
    if (!r) {
      const rec = this.t.vp.objects.get(hit.item.id);
      rec.geomRaw = getGeometry(hit.item.src).raw;
      try { r = planarRegion(hit.item, rec, hit.faceIndex); } catch (e) { console.error(e); return null; }
      r.item = hit.item;
      // 同一區域內的所有三角形共用快取
      this.cache.set(key, r);
    }
    return r;
  }
  move(ev) {
    if (this.busy) return;
    const r = this.region(ev);
    if (!r) { this.hl.visible = false; return; }
    this.hl.visible = true;
    const g = new THREE.BufferGeometry().setFromPoints(r.world.map((p) => p.clone().addScaledVector(r.normal, 0.05)));
    this.hl.geometry.dispose();
    this.hl.geometry = g;
  }
  async click(ev) {
    if (this.busy) return;
    const r = this.region(ev);
    if (!r) return;
    this.busy = true;
    const prev = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x43a047, transparent: true, opacity: 0.5, depthTest: false }));
    prev.renderOrder = 9;
    prev.matrixAutoUpdate = false;
    prev.matrix.copy(r.matrix);
    this.t.vp.overlay.add(prev);
    const show = (d) => {
      if (!d) { prev.visible = false; return; }
      prev.visible = true;
      prev.material.color.set(d > 0 ? 0x43a047 : 0xe53935);
      const shapes = r.contours.map((c) => new THREE.Shape(c.map(([x, y]) => new THREE.Vector2(x, y))));
      const g = new THREE.ExtrudeGeometry(shapes, { depth: Math.abs(d), bevelEnabled: false });
      if (d < 0) g.translate(0, 0, d);
      prev.geometry.dispose(); prev.geometry = g;
    };
    show(10);
    const res = await this.t.ui.form('推拉面', [
      { key: 'dist', label: '距離 (mm)，正值外推、負值內壓', type: 'number', value: 10, onInput: (v) => show(+v) },
    ]);
    prev.removeFromParent();
    this.busy = false;
    this.cache.clear();
    this.hl.visible = false;
    if (res && +res.dist) this.t.ops.pressPull(r.item, r, +res.dist);
  }
  key(ev) { if (ev.key === 'Escape') { this.t.select(); return true; } }
}

// ---------------- 吸附 ----------------
export class SnapTool {
  constructor(t) {
    this.t = t; this.id = 'snap'; this.suspendGizmo = true;
    this.hint = '吸附：先點「要移動的物件」的某個面，再點「目標物件」的面，兩個面會貼合在一起・Esc 結束';
  }
  start() {
    this.mark = new THREE.Mesh(new THREE.CircleGeometry(2.5, 24), new THREE.MeshBasicMaterial({ color: 0xff6d00, transparent: true, opacity: 0.7, depthTest: false, side: THREE.DoubleSide }));
    this.mark.renderOrder = 10; this.mark.visible = false;
    this.t.vp.overlay.add(this.mark);
  }
  move(ev) {
    const hit = this.t.vp.pick(ev, { sketches: false });
    this.mark.visible = !!hit?.normal;
    if (hit?.normal) { this.mark.position.copy(hit.point).addScaledVector(hit.normal, 0.05); this.mark.lookAt(hit.point.clone().add(hit.normal)); }
  }
  click(ev) {
    const hit = this.t.vp.pick(ev, { sketches: false });
    if (!hit?.normal) return;
    if (!this.first) {
      if (hit.item.locked) return this.t.ui.toast('此物件已鎖定', true);
      const ids = this.t.app.expandGroup([hit.item.id]);
      this.first = { ids, p: hit.point.clone(), n: hit.normal.clone() };
      this.t.doc.select(ids);
      this.t.ui.hint('吸附：現在點選「目標物件」上要貼合的面');
      return;
    }
    if (this.first.ids.includes(hit.item.id)) return this.t.ui.toast('請點選另一個物件');
    const items = this.first.ids.map((id) => this.t.doc.get(id)).filter(Boolean);
    this.t.ops.snapFaces(items, this.first.p, this.first.n, hit.point, hit.normal);
    this.first = null;
    this.t.select();
  }
  key(ev) { if (ev.key === 'Escape') { this.t.select(); return true; } }
}

// ---------------- 工作平面 ----------------
export class WorkplaneTool {
  constructor(t) {
    this.t = t; this.id = 'workplane'; this.suspendGizmo = true;
    this.hint = '工作平面：點選任一實體表面，把格線移到該面上（點空白處恢復地面）';
  }
  click(ev) {
    const hit = this.t.vp.pick(ev);
    if (hit?.item.kind === 'sketch') this.t.vp.setWorkplane(new THREE.Matrix4().fromArray(hit.item.matrix));
    else if (hit?.normal) this.t.vp.setWorkplane(snappedFaceFrame(hit, this.t.vp.snap)); else this.t.vp.setWorkplane(null);
    this.t.select();
  }
  key(ev) { if (ev.key === 'Escape') { this.t.select(); return true; } }
}

// ---------------- 對齊（123D 式：在選取範圍周圍點圓點） ----------------
export class AlignTool {
  constructor(t) {
    this.t = t; this.id = 'align'; this.suspendGizmo = true;
    this.hint = '對齊：滑鼠移到圓點上可預覽，點一下套用（X＝前方一排、Y＝左側一排、Z＝角落直排；兩端＝靠齊邊、中間＝置中）・可連續對齊多個方向・按 ✓ 或 Esc 完成・Shift+點物件可增減選取';
  }
  start() {
    const vp = this.t.vp;
    this.ui = document.createElement('div');
    this.ui.className = 'align-ui';
    vp.container.appendChild(this.ui);
    this.ok = document.createElement('button');
    this.ok.className = 'align-ok'; this.ok.title = '完成對齊'; this.ok.textContent = '✓';
    this.ok.onclick = () => this.t.select();
    this.ui.appendChild(this.ok);
    this.build();
    const loop = () => { if (!this.ui) return; this.place(); this.raf = requestAnimationFrame(loop); };
    loop();
  }
  end() {
    cancelAnimationFrame(this.raf);
    this.unpreview();
    this.ui?.remove(); this.ui = null;
  }
  build() {
    const vp = this.t.vp;
    this.unpreview();
    vp.overlay.clear();
    this.ui.querySelectorAll('.al-dot').forEach((d) => d.remove());
    this.dots = [];
    const sel = this.t.doc.selected();
    if (sel.length < 2) {
      this.ok.style.display = 'none';
      this.t.ui.hint('對齊：請先選取 2 個以上物件（點物件、Shift+點加選或左鍵框選）');
      return;
    }
    this.t.ui.hint(this.hint);
    this.ok.style.display = '';
    const b = vp.worldBox(sel);
    this.box = b;
    const { min: a, max: c } = b;
    const z = a.z + 0.4;
    const sx = c.x - a.x, sy = c.y - a.y;
    const m = Math.max(6, 0.18 * Math.max(sx, sy, c.z - a.z));
    // 底面範圍（淺藍）
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(sx || 0.1, sy || 0.1), new THREE.MeshBasicMaterial({ color: 0x1e88e5, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    quad.position.set((a.x + c.x) / 2, (a.y + c.y) / 2, z);
    quad.raycast = () => {};
    quad.renderOrder = 3;
    vp.overlay.add(quad);
    const V = (x, y, zz) => new THREE.Vector3(x, y, zz);
    const cx = (a.x + c.x) / 2, cy = (a.y + c.y) / 2, cz = (a.z + c.z) / 2;
    const seg = [
      V(a.x, a.y, z), V(c.x, a.y, z), V(c.x, a.y, z), V(c.x, c.y, z), V(c.x, c.y, z), V(a.x, c.y, z), V(a.x, c.y, z), V(a.x, a.y, z),
      V(cx, a.y, z), V(cx, c.y, z), V(a.x, cy, z), V(c.x, cy, z),
    ];
    const add = (axis, mode, pos, foot) => { seg.push(pos, foot); this.addDot(axis, mode, pos); };
    // X：前方一排
    add('x', 'min', V(a.x, a.y - m, z), V(a.x, a.y, z));
    add('x', 'center', V(cx, a.y - m, z), V(cx, a.y, z));
    add('x', 'max', V(c.x, a.y - m, z), V(c.x, a.y, z));
    // Y：左側一排
    add('y', 'min', V(a.x - m, a.y, z), V(a.x, a.y, z));
    add('y', 'center', V(a.x - m, cy, z), V(a.x, cy, z));
    add('y', 'max', V(a.x - m, c.y, z), V(a.x, c.y, z));
    // Z：右前角直排
    const zx = c.x + m * 0.7, zy = a.y - m * 0.7;
    add('z', 'min', V(zx, zy, a.z), V(c.x, a.y, a.z));
    add('z', 'center', V(zx, zy, cz), V(c.x, a.y, cz));
    add('z', 'max', V(zx, zy, c.z), V(c.x, a.y, c.z));
    seg.push(V(zx, zy, a.z), V(zx, zy, c.z));
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), new THREE.LineBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.8, depthTest: false }));
    lines.renderOrder = 5;
    lines.raycast = () => {};
    vp.overlay.add(lines);
    this.place();
  }
  addDot(axis, mode, pos) {
    const d = document.createElement('div');
    d.className = 'al-dot ax-' + axis;
    const names = { x: { min: '靠左', center: '左右置中', max: '靠右' }, y: { min: '靠前', center: '前後置中', max: '靠後' }, z: { min: '靠底', center: '上下置中', max: '靠頂' } };
    d.title = `${axis.toUpperCase()}：${names[axis][mode]}`;
    d.onpointerenter = () => this.preview(axis, mode);
    d.onpointerleave = () => this.unpreview();
    d.onpointerdown = (e) => { e.stopPropagation(); e.preventDefault(); };
    d.onclick = (e) => {
      e.stopPropagation();
      this.unpreview();
      this.t.ops.align(axis, mode);
      this.build();
    };
    this.ui.appendChild(d);
    this.dots.push({ el: d, pos });
  }
  place() {
    const vp = this.t.vp, r = vp.renderer.domElement.getBoundingClientRect(), cr = vp.container.getBoundingClientRect();
    const toScr = (p) => { const v = p.clone().project(vp.camera); return [r.left - cr.left + (v.x + 1) / 2 * r.width, r.top - cr.top + (1 - v.y) / 2 * r.height, v.z]; };
    for (const { el, pos } of this.dots || []) {
      const [x, y, zz] = toScr(pos);
      el.style.display = zz > 1 ? 'none' : '';
      el.style.left = x + 'px'; el.style.top = y + 'px';
    }
    if (this.box && this.ok.style.display !== 'none') {
      const b = this.box;
      const [x, y] = toScr(new THREE.Vector3(b.min.x, (b.min.y + b.max.y) / 2, b.min.z));
      this.ok.style.left = x - 70 + 'px'; this.ok.style.top = y + 'px';
    }
  }
  preview(axis, mode) {
    const vp = this.t.vp, sel = this.t.doc.selected();
    const k = 'xyz'.indexOf(axis), all = this.box;
    const pick = (b) => mode === 'min' ? b.min.getComponent(k) : mode === 'max' ? b.max.getComponent(k) : (b.min.getComponent(k) + b.max.getComponent(k)) / 2;
    const target = pick(all);
    this.previewed = [];
    for (const it of sel) {
      const rec = vp.objects.get(it.id);
      if (!rec) continue;
      const t = [0, 0, 0]; t[k] = target - pick(vp.worldBox([it]));
      rec.obj.matrix.makeTranslation(...t).multiply(new THREE.Matrix4().fromArray(it.matrix));
      rec.obj.matrixWorldNeedsUpdate = true;
      this.previewed.push(it);
    }
  }
  unpreview() {
    const vp = this.t.vp;
    for (const it of this.previewed || []) {
      const rec = vp.objects.get(it.id);
      if (rec) { rec.obj.matrix.fromArray(it.matrix); rec.obj.matrixWorldNeedsUpdate = true; }
    }
    this.previewed = null;
  }
  click(ev) {
    const { doc, vp } = this.t;
    const hit = vp.pick(ev);
    if (!hit) { if (!ev.shiftKey) this.t.select(); return; }
    const ids = this.t.app.expandGroup([hit.item.id]);
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
      doc.select(doc.selection.includes(hit.item.id) ? doc.selection.filter((x) => !ids.includes(x)) : [...new Set([...doc.selection, ...ids])]);
    } else doc.select(ids);
    this.build();
  }
  key(ev) {
    if (ev.key === 'Escape' || ev.key === 'Enter') { this.t.select(); return true; }
    return false;
  }
}
