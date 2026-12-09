// 建模指令：布林、鏡射、陣列、凸包、平滑、切割、對齊、擠出、旋轉、推拉、文字
import * as THREE from 'three';
import { M, worldManifold, manifoldToSource, textContours, revolvePrep, PRIMS, mat4 } from './geom.js';
import { nextColor, uid } from './doc.js';

export class Ops {
  constructor(doc, vp, ui) {
    this.doc = doc; this.vp = vp; this.ui = ui;
  }
  bodies() { return this.doc.selected().filter((i) => i.kind === 'body'); }
  sketches() { return this.doc.selected().filter((i) => i.kind === 'sketch'); }
  need(n, what = '實體') {
    const b = this.bodies();
    if (b.length < n) { this.ui.toast(`請先選取 ${n} 個以上的${what}（Shift+點選可多選）`); return null; }
    return b;
  }
  W(it) { return worldManifold(it.src, new THREE.Matrix4().fromArray(it.matrix)); }

  bodyFrom(m, base = {}) {
    if (m.isEmpty()) { m.delete(); throw new Error('結果為空（物件沒有重疊？）'); }
    const { src, offset } = manifoldToSource(m);
    m.delete();
    return {
      kind: 'body', name: base.name || this.doc.autoName('實體'), color: base.color || nextColor(),
      hole: false, visible: true, src, matrix: new THREE.Matrix4().makeTranslation(...offset).toArray(),
    };
  }
  run(label, fn) {
    try {
      const r = fn();
      this.doc.commit();
      if (label) this.ui.toast(label);
      return r;
    } catch (e) {
      console.error(e);
      this.ui.toast('無法完成：' + (e.message || e), true);
    }
  }

  // ---- 布林 ----
  boolean(op) {
    const b = this.need(2);
    if (!b) return;
    this.run({ union: '已合併', subtract: '已減去', intersect: '已取交集' }[op], () => {
      const ms = b.map((it) => this.W(it));
      let r;
      if (op === 'union') r = M.Manifold.union(ms);
      else if (op === 'intersect') r = M.Manifold.intersection(ms);
      else r = M.Manifold.difference(ms);
      ms.forEach((m) => m.delete());
      const body = this.bodyFrom(r, { name: b[0].name, color: b[0].color });
      this.doc.remove(b.map((i) => i.id));
      this.doc.add(body);
    });
  }
  // Tinkercad 式群組：實體聯集後減去孔洞
  group() {
    const b = this.need(2);
    if (!b) return;
    this.run('已群組（孔洞已挖除）', () => {
      const solids = b.filter((i) => !i.hole), holes = b.filter((i) => i.hole);
      if (!solids.length) throw new Error('至少需要一個實心物件');
      const sm = solids.map((it) => this.W(it));
      let r = M.Manifold.union(sm);
      sm.forEach((m) => m.delete());
      if (holes.length) {
        const hm = holes.map((it) => this.W(it));
        const hu = M.Manifold.union(hm);
        hm.forEach((m) => m.delete());
        const r2 = r.subtract(hu);
        r.delete(); hu.delete(); r = r2;
      }
      const body = this.bodyFrom(r, { color: solids[0].color });
      this.doc.remove(b.map((i) => i.id));
      this.doc.add(body);
    });
  }
  toggleHole() {
    const b = this.need(1);
    if (!b) return;
    const v = !b[0].hole;
    b.forEach((it) => this.doc.replace(it.id, { hole: v }));
    this.doc.commit();
    this.ui.toast(v ? '已設為孔洞（群組時會被挖除）' : '已設為實心');
  }
  decompose() {
    const b = this.need(1);
    if (!b) return;
    this.run('已拆分為獨立零件', () => {
      const ids = [];
      for (const it of b) {
        const m = this.W(it);
        const parts = m.decompose();
        m.delete();
        if (parts.length <= 1) { parts.forEach((p) => p.delete()); ids.push(it.id); continue; }
        this.doc.remove([it.id]);
        parts.forEach((p, k) => ids.push(this.doc.add(this.bodyFrom(p, { name: `${it.name}-${k + 1}`, color: k ? nextColor() : it.color }), { select: false }).id));
      }
      this.doc.selection = ids;
    });
  }

  // ---- 編輯 ----
  remove() {
    if (!this.doc.selection.length) return;
    this.doc.remove(this.doc.selection);
    this.doc.commit();
  }
  duplicate(offset = [10, 10, 0]) {
    const sel = this.doc.selected();
    if (!sel.length) return;
    const ids = sel.map((it) => {
      const m = new THREE.Matrix4().makeTranslation(...offset).multiply(new THREE.Matrix4().fromArray(it.matrix));
      return this.doc.add({ ...it, id: undefined, name: this.doc.autoName(it.name.replace(/ \d+$/, '')), matrix: m.toArray() }, { select: false }).id;
    });
    this.doc.selection = ids;
    this.doc.commit();
  }
  mirror(axis) {
    const b = this.need(1);
    if (!b) return;
    this.run('已鏡射', () => {
      const n = [0, 0, 0]; n['xyz'.indexOf(axis)] = 1;
      const box = this.vp.worldBox(b);
      const c = box.getCenter(new THREE.Vector3());
      for (const it of b) {
        const m = this.W(it);
        const r = m.translate([-c.x, -c.y, -c.z]).mirror(n).translate([c.x, c.y, c.z]);
        m.delete();
        const nb = this.bodyFrom(r, it);
        this.doc.replace(it.id, { src: nb.src, matrix: nb.matrix });
      }
    });
  }
  transformWorld(items, m4) {
    for (const it of items) {
      const m = m4.clone().multiply(new THREE.Matrix4().fromArray(it.matrix));
      this.doc.replace(it.id, { matrix: m.toArray() });
    }
  }
  drop() {
    const sel = this.doc.selected();
    if (!sel.length) return;
    // 將每個物件的最低點放到工作平面（世界 Z 方向）
    const wpZ = new THREE.Vector3().setFromMatrixPosition(this.vp.wpMatrix).z;
    for (const it of sel) {
      const box = this.vp.worldBox([it]);
      if (box.isEmpty()) continue;
      this.transformWorld([it], new THREE.Matrix4().makeTranslation(0, 0, wpZ - box.min.z));
    }
    this.doc.commit();
    this.ui.toast('已落到工作平面');
  }
  align(axis, mode) {
    const sel = this.doc.selected();
    if (sel.length < 2) { this.ui.toast('對齊需要選取 2 個以上物件'); return; }
    const k = 'xyz'.indexOf(axis);
    const all = this.vp.worldBox(sel);
    const target = mode === 'min' ? all.min.getComponent(k) : mode === 'max' ? all.max.getComponent(k) : (all.min.getComponent(k) + all.max.getComponent(k)) / 2;
    for (const it of sel) {
      const b = this.vp.worldBox([it]);
      const cur = mode === 'min' ? b.min.getComponent(k) : mode === 'max' ? b.max.getComponent(k) : (b.min.getComponent(k) + b.max.getComponent(k)) / 2;
      const t = [0, 0, 0]; t[k] = target - cur;
      this.transformWorld([it], new THREE.Matrix4().makeTranslation(...t));
    }
    this.doc.commit();
  }
  arrayLinear(count, dx, dy, dz, merge) {
    const sel = this.doc.selected();
    if (!sel.length) return this.ui.toast('請先選取物件');
    this.run(`已建立 ${count} 個複本`, () => {
      const ids = sel.map((i) => i.id);
      for (let n = 1; n < count; n++) {
        for (const it of sel) {
          const m = new THREE.Matrix4().makeTranslation(dx * n, dy * n, dz * n).multiply(new THREE.Matrix4().fromArray(it.matrix));
          ids.push(this.doc.add({ ...it, id: undefined, name: `${it.name}-${n + 1}`, matrix: m.toArray() }, { select: false }).id);
        }
      }
      this.doc.selection = ids;
      if (merge) this.mergeSelection();
    });
  }
  arrayCircular(count, total, cx, cy, merge) {
    const sel = this.doc.selected();
    if (!sel.length) return this.ui.toast('請先選取物件');
    this.run(`已建立環形陣列 ${count} 個`, () => {
      const ids = sel.map((i) => i.id);
      const step = Math.abs(total - 360) < 1e-6 ? 360 / count : total / Math.max(1, count - 1);
      for (let n = 1; n < count; n++) {
        const rot = new THREE.Matrix4().makeTranslation(cx, cy, 0)
          .multiply(new THREE.Matrix4().makeRotationZ(THREE.MathUtils.degToRad(step * n)))
          .multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, 0));
        for (const it of sel) {
          const m = rot.clone().multiply(new THREE.Matrix4().fromArray(it.matrix));
          ids.push(this.doc.add({ ...it, id: undefined, name: `${it.name}-${n + 1}`, matrix: m.toArray() }, { select: false }).id);
        }
      }
      this.doc.selection = ids;
      if (merge) this.mergeSelection();
    });
  }
  mergeSelection() {
    const b = this.bodies();
    if (b.length < 2) return;
    const ms = b.map((it) => this.W(it));
    const r = M.Manifold.union(ms);
    ms.forEach((m) => m.delete());
    const body = this.bodyFrom(r, b[0]);
    body.name = b[0].name;
    this.doc.remove(b.map((i) => i.id));
    this.doc.add(body);
  }
  hull() {
    const b = this.need(1);
    if (!b) return;
    this.run('已建立凸包', () => {
      const ms = b.map((it) => this.W(it));
      const r = M.Manifold.hull(ms);
      ms.forEach((m) => m.delete());
      const body = this.bodyFrom(r, b[0]);
      this.doc.remove(b.map((i) => i.id));
      this.doc.add(body);
    });
  }
  smooth(level) {
    const b = this.need(1);
    if (!b) return;
    this.run('已平滑化', () => {
      for (const it of b) {
        const m = this.W(it);
        if (m.numTri() * Math.pow(4, level) > 600000) { m.delete(); throw new Error('物件太複雜，請降低平滑等級'); }
        const s = m.smoothOut(50, 0);
        const r = s.refine(Math.pow(2, level));
        m.delete(); s.delete();
        const nb = this.bodyFrom(r, it);
        this.doc.replace(it.id, { src: nb.src, matrix: nb.matrix });
      }
    });
  }
  // 以 Minkowski 和產生圓角（外擴 r）
  roundOver(r) {
    const b = this.need(1);
    if (!b) return;
    this.run('已圓角化', () => {
      for (const it of b) {
        const m = this.W(it);
        if (m.numTri() > 20000) { m.delete(); throw new Error('物件太複雜，無法進行圓角化'); }
        const s = M.Manifold.sphere(r, 16);
        const res = m.minkowskiSum(s);
        m.delete(); s.delete();
        const nb = this.bodyFrom(res, it);
        this.doc.replace(it.id, { src: nb.src, matrix: nb.matrix });
      }
    });
  }
  split(axis, offset, keep) {
    const b = this.need(1);
    if (!b) return;
    this.run('已切割', () => {
      const n = [0, 0, 0]; n['xyz'.indexOf(axis)] = 1;
      const ids = [];
      for (const it of b) {
        const m = this.W(it);
        const [pos, neg] = m.splitByPlane(n, offset);
        m.delete();
        this.doc.remove([it.id]);
        if (keep !== 'neg' && !pos.isEmpty()) ids.push(this.doc.add(this.bodyFrom(pos, { name: it.name + '-A', color: it.color }), { select: false }).id); else pos.delete();
        if (keep !== 'pos' && !neg.isEmpty()) ids.push(this.doc.add(this.bodyFrom(neg, { name: it.name + '-B', color: nextColor() }), { select: false }).id); else neg.delete();
      }
      this.doc.selection = ids;
    });
  }
  // 薄殼：以自身向內偏移近似（使用 Minkowski 差，適用於一般形體）
  shell(t) {
    const b = this.need(1);
    if (!b) return;
    this.run('已挖空成薄殼（底部開口請另行切割）', () => {
      for (const it of b) {
        const m = this.W(it);
        if (m.numTri() > 20000) { m.delete(); throw new Error('物件太複雜，無法挖空'); }
        const s = M.Manifold.sphere(t, 12);
        const inner = m.minkowskiDifference(s);
        const r = m.subtract(inner);
        m.delete(); s.delete(); inner.delete();
        const nb = this.bodyFrom(r, it);
        this.doc.replace(it.id, { src: nb.src, matrix: nb.matrix });
      }
    });
  }
  setSize(it, size) {
    // 以世界外框尺寸縮放（沿物件局部軸）
    const cur = this.vp.worldBox([it]).getSize(new THREE.Vector3());
    const s = new THREE.Vector3(size.x / (cur.x || 1), size.y / (cur.y || 1), size.z / (cur.z || 1));
    const box = this.vp.worldBox([it]);
    const anchor = new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z);
    const m = new THREE.Matrix4().makeTranslation(anchor.x, anchor.y, anchor.z)
      .multiply(new THREE.Matrix4().makeScale(s.x, s.y, s.z))
      .multiply(new THREE.Matrix4().makeTranslation(-anchor.x, -anchor.y, -anchor.z));
    this.transformWorld([it], m);
    this.doc.commit();
  }

  // ---- 新增 ----
  addPrim(kind, matrix, params) {
    const p = PRIMS[kind];
    const it = this.doc.add({
      kind: 'body', name: this.doc.autoName(p.name), color: nextColor(), hole: false,
      src: { type: 'prim', kind, params: { ...p.params, ...params } }, matrix: matrix.toArray(),
    });
    this.doc.commit();
    return it;
  }
  addText(params, matrix) {
    const contours = textContours(params.text, params.font, params.bold, params.size);
    if (!contours.length) return this.ui.toast('沒有可產生的文字', true);
    const it = this.doc.add({
      kind: 'body', name: this.doc.autoName('文字'), color: nextColor(), hole: false,
      src: { type: 'text', params: { ...params }, contours }, matrix: matrix.toArray(),
    });
    this.doc.commit();
    return it;
  }
  updateParams(it, params) {
    let src;
    if (it.src.type === 'text') {
      const p = { ...it.src.params, ...params };
      const contours = (p.text !== it.src.params.text || p.font !== it.src.params.font || p.bold !== it.src.params.bold || p.size !== it.src.params.size)
        ? textContours(p.text, p.font, p.bold, p.size) : it.src.contours;
      src = { ...it.src, params: p, contours };
    } else src = { ...it.src, params: { ...it.src.params, ...params } };
    this.doc.replace(it.id, { src });
    this.doc.commit();
  }

  // ---- 草圖 → 實體 ----
  sketchGroups(sketches) {
    // 相同平面的草圖合併（內部輪廓自動成為孔）
    const groups = [];
    for (const s of sketches) {
      const g = groups.find((g) => g.matrix.every((v, i) => Math.abs(v - s.matrix[i]) < 1e-6));
      if (g) g.contours.push(...s.contours), g.ids.push(s.id);
      else groups.push({ matrix: s.matrix, contours: [...s.contours], ids: [s.id] });
    }
    return groups;
  }
  // mode: new | join | cut
  buildFromSketch(type, params, mode, keepSketch, preview = false) {
    const sk = this.sketches();
    const groups = this.sketchGroups(sk);
    const results = [];
    for (const g of groups) {
      let src;
      if (type === 'extrude') src = { type: 'extrude', contours: g.contours, params: { ...params } };
      else {
        const { contours, axisMatrix } = revolvePrep(g.contours, params.axis);
        src = { type: 'revolve', contours, axisMatrix, params: { angle: params.angle } };
      }
      results.push({ src, matrix: g.matrix, ids: g.ids });
    }
    if (preview) return results;
    this.run(type === 'extrude' ? '已擠出' : '已旋轉成形', () => {
      const newIds = [];
      for (const r of results) {
        const body = {
          kind: 'body', name: this.doc.autoName(type === 'extrude' ? '擠出' : '旋轉體'), color: nextColor(),
          hole: false, src: r.src, matrix: r.matrix.slice(),
        };
        if (mode === 'new') { newIds.push(this.doc.add(body, { select: false }).id); continue; }
        const tool = worldManifold(r.src, new THREE.Matrix4().fromArray(r.matrix));
        const tb = tool.boundingBox();
        const tbox = new THREE.Box3(new THREE.Vector3(...tb.min), new THREE.Vector3(...tb.max));
        const targets = this.doc.items.filter((i) => i.kind === 'body' && !i.hole && i.visible !== false && this.vp.worldBox([i]).intersectsBox(tbox));
        if (!targets.length) {
          tool.delete();
          if (mode === 'cut') throw new Error('切除範圍內沒有實體');
          newIds.push(this.doc.add(body, { select: false }).id); continue;
        }
        if (mode === 'cut') {
          for (const t of targets) {
            const m = this.W(t);
            const res = m.subtract(tool);
            m.delete();
            if (res.isEmpty()) { res.delete(); this.doc.remove([t.id]); continue; }
            const nb = this.bodyFrom(res, t);
            this.doc.replace(t.id, { src: nb.src, matrix: nb.matrix });
            newIds.push(t.id);
          }
          tool.delete();
        } else {
          const ms = targets.map((t) => this.W(t));
          const res = M.Manifold.union([...ms, tool]);
          ms.forEach((m) => m.delete()); tool.delete();
          const nb = this.bodyFrom(res, targets[0]);
          nb.name = targets[0].name;
          this.doc.remove(targets.map((t) => t.id));
          newIds.push(this.doc.add(nb, { select: false }).id);
        }
      }
      if (!keepSketch) this.doc.remove(results.flatMap((r) => r.ids));
      else results.forEach((r) => r.ids.forEach((id) => this.doc.replace(id, { visible: false })));
      this.doc.selection = newIds;
    });
  }

  // 推拉面：region = {contours, matrix(面座標系)}，dist 正值外推、負值內壓
  pressPull(it, region, dist) {
    this.run(dist > 0 ? '已向外推出' : '已向內壓入', () => {
      const cs = new M.CrossSection(region.contours, 'Positive');
      const eps = 0.01;
      let prism;
      if (dist > 0) prism = cs.extrude(dist + eps).translate([0, 0, -eps]);
      else prism = cs.extrude(-dist + eps).translate([0, 0, dist]);
      cs.delete();
      const tool = prism.transform(mat4(region.matrix));
      prism.delete();
      const m = this.W(it);
      const res = dist > 0 ? m.add(tool) : m.subtract(tool);
      m.delete(); tool.delete();
      const nb = this.bodyFrom(res, it);
      this.doc.replace(it.id, { src: nb.src, matrix: nb.matrix });
    });
  }

  // ---- 群組（保留各零件，可再取消群組）----
  groupItems() {
    const sel = this.doc.selected();
    if (sel.length < 2) return this.ui.toast('請選取 2 個以上物件再群組');
    const g = uid();
    sel.forEach((it) => this.doc.replace(it.id, { group: g }));
    this.doc.commit();
    this.ui.toast('已群組（點任一零件會一起選取）');
  }
  ungroup() {
    const sel = this.doc.selected().filter((i) => i.group);
    if (!sel.length) return this.ui.toast('選取的物件沒有群組');
    sel.forEach((it) => this.doc.replace(it.id, { group: undefined }));
    this.doc.commit();
    this.ui.toast('已取消群組');
  }
  ungroupAll() {
    this.doc.items.forEach((it) => it.group && this.doc.replace(it.id, { group: undefined }));
    this.doc.commit();
    this.ui.toast('已取消全部群組');
  }

  // ---- 草圖偏移 ----
  offsetSketch(d) {
    const sk = this.sketches();
    if (!sk.length) return this.ui.toast('請先選取草圖');
    this.run('已偏移草圖', () => {
      const ids = [];
      for (const s of sk) {
        const cs = new M.CrossSection(s.contours, 'EvenOdd');
        const o = cs.offset(d, 'Round', 2, 48);
        const contours = o.toPolygons();
        cs.delete(); o.delete();
        if (!contours.length) throw new Error('偏移後形狀消失了');
        ids.push(this.doc.add({ kind: 'sketch', name: this.doc.autoName('草圖'), shape: { type: 'free', contours }, contours, matrix: s.matrix.slice() }, { select: false }).id);
      }
      this.doc.selection = ids;
    });
  }

  // ---- 斷面混成 / 掃掠 ----
  worldRing(sketch, contour) {
    const m = new THREE.Matrix4().fromArray(sketch.matrix);
    return contour.map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(m));
  }
  ringsBody(rings, closedLoop, name) {
    const N = rings[0].length, R = rings.length;
    const verts = new Float32Array(N * R * 3);
    rings.forEach((r, i) => r.forEach((p, j) => verts.set([p.x, p.y, p.z], (i * N + j) * 3)));
    const tris = [];
    const nSeg = closedLoop ? R : R - 1;
    for (let i = 0; i < nSeg; i++) {
      const i2 = (i + 1) % R;
      for (let j = 0; j < N; j++) {
        const a = i * N + j, b = i * N + ((j + 1) % N), c = i2 * N + ((j + 1) % N), d = i2 * N + j;
        tris.push(a, b, c, a, c, d);
      }
    }
    if (!closedLoop) {
      for (const [ri, flip] of [[0, true], [R - 1, false]]) {
        const ring = rings[ri];
        const n = new THREE.Vector3();
        for (let j = 0; j < N; j++) { const p = ring[j], q = ring[(j + 1) % N]; n.x += (p.y - q.y) * (p.z + q.z); n.y += (p.z - q.z) * (p.x + q.x); n.z += (p.x - q.x) * (p.y + q.y); }
        n.normalize();
        const ux = Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
        const u = ux.projectOnPlane(n).normalize(), v = new THREE.Vector3().crossVectors(n, u);
        const pts2 = ring.map((p) => new THREE.Vector2(p.dot(u), p.dot(v)));
        const faces = THREE.ShapeUtils.triangulateShape(pts2, []);
        for (const f of faces) {
          // 三角形以環的方向 n 為正；起始端需朝反方向
          const [a, b, c] = f.map((k) => ri * N + k);
          if (flip) tris.push(a, c, b); else tris.push(a, b, c);
        }
      }
    }
    const build = (T) => { const mesh = new M.Mesh({ numProp: 3, vertProperties: verts, triVerts: new Uint32Array(T) }); mesh.merge(); return M.Manifold.ofMesh(mesh); };
    let m;
    try { m = build(tris); } catch (e) { throw new Error('形狀自我交錯，無法產生實體（試著讓路徑轉彎平緩一點）'); }
    if (m.volume() < 0) {
      m.delete();
      const t2 = tris.slice();
      for (let k = 0; k < t2.length; k += 3) [t2[k + 1], t2[k + 2]] = [t2[k + 2], t2[k + 1]];
      m = build(t2);
    }
    const body = this.bodyFrom(m);
    body.name = this.doc.autoName(name);
    return body;
  }
  resample(pts, n) {
    const closed = pts.concat([pts[0]]);
    const L = [0];
    for (let i = 1; i < closed.length; i++) L.push(L[i - 1] + closed[i].distanceTo(closed[i - 1]));
    const tot = L[L.length - 1];
    const out = [];
    let k = 0;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * tot;
      while (L[k + 1] < t) k++;
      const f = (t - L[k]) / (L[k + 1] - L[k] || 1);
      out.push(closed[k].clone().lerp(closed[k + 1], f));
    }
    return out;
  }
  loft() {
    const sk = this.sketches();
    if (sk.length < 2) return this.ui.toast('斷面混成：請依序選取 2 個以上的草圖（例如底部方形、頂部圓形）');
    this.run('已完成斷面混成', () => {
      const N = 96;
      let rings = sk.map((s) => this.resample(this.worldRing(s, s.contours[0]), N));
      const normal = (r) => { const n = new THREE.Vector3(); for (let j = 0; j < r.length; j++) { const p = r[j], q = r[(j + 1) % r.length]; n.x += (p.y - q.y) * (p.z + q.z); n.y += (p.z - q.z) * (p.x + q.x); n.z += (p.x - q.x) * (p.y + q.y); } return n.normalize(); };
      const cen = (r) => r.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / r.length);
      const dir = cen(rings[rings.length - 1]).sub(cen(rings[0]));
      rings = rings.map((r) => (normal(r).dot(dir) < 0 ? r.slice().reverse() : r));
      // 對齊起點，避免扭曲
      for (let i = 1; i < rings.length; i++) {
        const prev = rings[i - 1], cur = rings[i];
        const cp = cen(prev), cc = cen(cur);
        let best = 0, bd = Infinity;
        for (let s = 0; s < N; s++) {
          let d = 0;
          for (let j = 0; j < N; j += 4) d += prev[j].clone().sub(cp).distanceToSquared(cur[(j + s) % N].clone().sub(cc));
          if (d < bd) { bd = d; best = s; }
        }
        rings[i] = cur.slice(best).concat(cur.slice(0, best));
      }
      const body = this.ringsBody(rings, false, '斷面混成');
      this.doc.remove(sk.map((s) => s.id));
      this.doc.add(body);
    });
  }
  sweep() {
    const sk = this.sketches();
    if (sk.length !== 2) return this.ui.toast('掃掠：先選「剖面」草圖，再 Shift 選「路徑」草圖（多段線或雲形線）');
    this.run('已完成掃掠', () => {
      const [prof, path] = sk;
      const pm = new THREE.Matrix4().fromArray(path.matrix);
      let pts, closed = false;
      const sh = path.shape || {};
      if (sh.type === 'polyline') pts = sh.pts.map(([x, y]) => new THREE.Vector3(x, y, 0));
      else if (sh.type === 'spline') pts = new THREE.CatmullRomCurve3(sh.pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal').getSpacedPoints(Math.max(40, sh.pts.length * 20));
      else { pts = path.contours[0].map(([x, y]) => new THREE.Vector3(x, y, 0)); closed = true; }
      pts = pts.map((p) => p.applyMatrix4(pm));
      if (pts.length < 2) throw new Error('路徑至少需要 2 點');
      // 剖面：以中心為原點的 2D 輪廓（逆時針）
      let c2 = prof.contours[0];
      let cx = 0, cy = 0; c2.forEach(([x, y]) => { cx += x; cy += y; }); cx /= c2.length; cy /= c2.length;
      c2 = c2.map(([x, y]) => [x - cx, y - cy]);
      let area = 0; for (let i = 0; i < c2.length; i++) { const p = c2[i], q = c2[(i + 1) % c2.length]; area += p[0] * q[1] - q[0] * p[1]; }
      if (area < 0) c2 = c2.slice().reverse();
      const n = pts.length;
      const tan = pts.map((p, i) => {
        const a = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
        const b = closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
        const t1 = p.clone().sub(a), t2 = b.clone().sub(p);
        if (t1.lengthSq()) t1.normalize(); if (t2.lengthSq()) t2.normalize();
        return t1.add(t2).normalize();
      });
      const profX = new THREE.Vector3(1, 0, 0).transformDirection(new THREE.Matrix4().fromArray(prof.matrix));
      let X = profX.clone().projectOnPlane(tan[0]);
      if (X.lengthSq() < 1e-6) X = new THREE.Vector3(0, 0, 1).projectOnPlane(tan[0]);
      X.normalize();
      const rings = [];
      for (let i = 0; i < n; i++) {
        if (i > 0) { X.projectOnPlane(tan[i]).normalize(); }
        const Y = new THREE.Vector3().crossVectors(tan[i], X);
        rings.push(c2.map(([x, y]) => pts[i].clone().addScaledVector(X, x).addScaledVector(Y, y)));
      }
      const body = this.ringsBody(rings, closed, '掃掠');
      this.doc.remove([prof.id, path.id]);
      this.doc.add(body);
    });
  }
  // 整體倒角（以八面體做 Minkowski 和）
  chamferOver(r) {
    const b = this.need(1);
    if (!b) return;
    this.run('已倒角化', () => {
      for (const it of b) {
        const m = this.W(it);
        if (m.numTri() > 20000) { m.delete(); throw new Error('物件太複雜，無法倒角化'); }
        const o = M.Manifold.hull([[r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r]]);
        const res = m.minkowskiSum(o);
        m.delete(); o.delete();
        const nb = this.bodyFrom(res, it);
        this.doc.replace(it.id, { src: nb.src, matrix: nb.matrix });
      }
    });
  }
  // 吸附：讓 A 的某個面貼到 B 的某個面
  snapFaces(aItems, p1, n1, p2, n2) {
    const q = new THREE.Quaternion().setFromUnitVectors(n1.clone().normalize(), n2.clone().normalize().negate());
    const m = new THREE.Matrix4().makeTranslation(p2.x, p2.y, p2.z)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
      .multiply(new THREE.Matrix4().makeTranslation(-p1.x, -p1.y, -p1.z));
    this.transformWorld(aItems, m);
    this.doc.commit();
    this.ui.toast('已吸附');
  }
}
