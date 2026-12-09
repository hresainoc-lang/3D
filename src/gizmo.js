// 123D 風格的「移動／旋轉」合一把手：箭頭拖曳移動、圓環拖曳旋轉，並可輸入精確數值
// 另外支援直接拖曳物件在工作平面上移動
import * as THREE from 'three';

const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const COL = [0xe53935, 0x43a047, 0x1e88e5];

export class MoveRotateGizmo {
  constructor(vp) {
    this.vp = vp;
    this.root = new THREE.Group();
    this.root.visible = false;
    vp.scene.add(this.root);
    this.handles = [];
    const mk = (geo, color, opacity = 1) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity }));
      m.renderOrder = 20;
      return m;
    };
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    for (let i = 0; i < 3; i++) {
      // 移動箭頭
      const arrow = new THREE.Group();
      const shaft = mk(new THREE.CylinderGeometry(0.018, 0.018, 0.75, 8), COL[i]);
      shaft.position.y = 0.55;
      const head = mk(new THREE.ConeGeometry(0.07, 0.22, 16), COL[i]);
      head.position.y = 1.0;
      const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.95, 6), pickMat);
      pick.position.y = 0.65;
      arrow.add(shaft, head, pick);
      if (i === 0) arrow.rotation.z = -Math.PI / 2;
      if (i === 2) arrow.rotation.x = Math.PI / 2;
      pick.userData = { type: 'move', axis: i, vis: [shaft, head] };
      this.root.add(arrow);
      this.handles.push(pick);
      // 旋轉圓環 + 把手球
      const ring = new THREE.Group();
      const torus = mk(new THREE.TorusGeometry(0.78, 0.008, 6, 96), COL[i], 0.45);
      const knob = mk(new THREE.SphereGeometry(0.055, 16, 12), COL[i], 0.95);
      knob.position.set(0.78 * Math.cos(Math.PI / 4), 0.78 * Math.sin(Math.PI / 4), 0);
      const rpick = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.06, 6, 48), pickMat);
      ring.add(torus, knob, rpick);
      if (i === 0) ring.rotation.y = Math.PI / 2;
      if (i === 1) ring.rotation.x = Math.PI / 2;
      rpick.userData = { type: 'rotate', axis: i, vis: [torus, knob] };
      this.root.add(ring);
      this.handles.push(rpick);
    }
    const center = mk(new THREE.SphereGeometry(0.05, 16, 12), 0x555555, 0.8);
    this.root.add(center);

    // 數值輸入框
    this.box = document.createElement('div');
    this.box.className = 'gz-input';
    this.box.innerHTML = '<input type="number" step="any"><span></span>';
    this.box.hidden = true;
    vp.container.appendChild(this.box);
    this.input = this.box.querySelector('input');
    this.unit = this.box.querySelector('span');
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { this.applyTyped(); }
      if (e.key === 'Escape') this.hideBox();
    });
    this.input.addEventListener('blur', () => setTimeout(() => this.hideBox(), 150));

    const el = vp.container;
    el.addEventListener('pointerdown', (e) => this.down(e), true);
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    this.hover = null;
  }

  // ---------- 顯示 ----------
  update(center) {
    if (!center) { this.root.visible = false; this.hideBox(); return; }
    this.root.visible = true;
    this.root.position.copy(center);
    this.center = center.clone();
  }
  frame() {
    if (!this.root.visible) return;
    const vp = this.vp, cam = vp.camera;
    const H = vp.container.clientHeight || 1;
    let wpp;
    if (cam.isOrthographicCamera) wpp = (cam.top - cam.bottom) / cam.zoom / H;
    else wpp = (2 * cam.position.distanceTo(this.root.position) * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / H;
    this.root.scale.setScalar(wpp * 95);
    if (!this.box.hidden && this.anchor) this.placeBox();
  }
  setHover(h) {
    if (this.hover === h) return;
    if (this.hover) for (const m of this.hover.userData.vis) { m.material.color.setHex(COL[this.hover.userData.axis]); m.material.opacity = m.userData.op ?? m.material.opacity; }
    this.hover = h;
    if (h) for (const m of h.userData.vis) { m.userData.op = m.material.opacity; m.material.color.setHex(0xffb300); m.material.opacity = 1; }
    this.vp.renderer.domElement.style.cursor = h ? 'pointer' : '';
  }
  pickHandle(e) {
    if (!this.root.visible) return null;
    this.vp.raycaster.setFromCamera(this.vp.ndc(e), this.vp.camera);
    this.root.updateMatrixWorld(true);
    const hits = this.vp.raycaster.intersectObjects(this.handles, false);
    return hits[0]?.object || null;
  }

  // ---------- 拖曳 ----------
  items() { return this.vp.doc.selected().filter((i) => !i.locked); }
  begin() {
    this.starts = this.items().map((it) => ({ it, start: new THREE.Matrix4().fromArray(it.matrix) }));
  }
  apply(delta) {
    for (const { it, start } of this.starts) {
      const rec = this.vp.objects.get(it.id);
      if (!rec) continue;
      rec.obj.matrix.copy(delta).multiply(start);
      rec.obj.matrixWorldNeedsUpdate = true;
    }
    this.vp.onGizmoChange?.();
  }
  deltaFor(type, axis, value) {
    if (type === 'move') return new THREE.Matrix4().makeTranslation(AX[axis].x * value, AX[axis].y * value, AX[axis].z * value);
    if (type === 'plane') return new THREE.Matrix4().makeTranslation(value.x, value.y, value.z);
    const c = this.dragCenter;
    return new THREE.Matrix4().makeTranslation(c.x, c.y, c.z)
      .multiply(new THREE.Matrix4().makeRotationAxis(AX[axis], THREE.MathUtils.degToRad(value)))
      .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  }
  commit() {
    for (const { it } of this.starts) {
      const rec = this.vp.objects.get(it.id);
      if (rec) this.vp.doc.replace(it.id, { matrix: rec.obj.matrix.toArray() });
    }
    this.vp.doc.commit();
  }
  axisParam(e, axis) {
    const ray = this.vp.ray(e);
    const a = AX[axis], c = this.dragCenter;
    const w0 = c.clone().sub(ray.origin);
    const b = a.dot(ray.direction), d = a.dot(w0), ee = ray.direction.dot(w0);
    const den = 1 - b * b;
    if (den < 1e-4) return null;
    return (b * ee - d) / den;
  }
  ringAngle(e, axis) {
    const ray = this.vp.ray(e);
    const a = AX[axis];
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(a, this.dragCenter);
    const p = new THREE.Vector3();
    if (!ray.intersectPlane(plane, p)) return null;
    p.sub(this.dragCenter);
    const u = AX[(axis + 1) % 3], v = AX[(axis + 2) % 3];
    return THREE.MathUtils.radToDeg(Math.atan2(p.dot(v), p.dot(u)));
  }

  down(e) {
    if (e.button !== 0) return;
    const vp = this.vp;
    if (vp.tc.axis) return;
    const h = this.pickHandle(e);
    if (h) {
      e.stopPropagation();
      e.preventDefault();
      this.hideBox();
      const { type, axis } = h.userData;
      this.drag = { type, axis, x: e.clientX, y: e.clientY, moved: false, value: 0 };
      this.dragCenter = this.center.clone();
      this.begin();
      if (type === 'move') this.drag.s0 = this.axisParam(e, axis);
      else { this.drag.a0 = this.ringAngle(e, axis); this.drag.acc = 0; this.drag.prev = this.drag.a0; }
      vp.controls.enabled = false;
      return;
    }
    // 直接拖曳物件
    const tool = vp.app?.tools?.tool;
    if (!tool || tool.id !== 'select') return;
    const hit = vp.pick(e, { sketches: true });
    if (!hit || hit.item.locked) return;
    let sel = vp.doc.selection;
    if (!sel.includes(hit.item.id)) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) return;
      vp.doc.select(vp.app.expandGroup([hit.item.id]));
    }
    const n = new THREE.Vector3(0, 0, 1).transformDirection(vp.wpMatrix);
    this.drag = { type: 'plane', x: e.clientX, y: e.clientY, moved: false, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, hit.point), p0: hit.point.clone() };
    this.begin();
    vp.controls.enabled = false;
  }
  move(e) {
    const d = this.drag;
    if (!d) {
      if (e.target === this.vp.renderer.domElement && !e.buttons) this.setHover(this.pickHandle(e));
      return;
    }
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    d.moved = true;
    const vp = this.vp;
    let value;
    if (d.type === 'move') {
      const s = this.axisParam(e, d.axis);
      if (s === null || d.s0 === null) return;
      value = s - d.s0;
      if (vp.snap) value = Math.round(value / vp.snap) * vp.snap;
    } else if (d.type === 'rotate') {
      const a = this.ringAngle(e, d.axis);
      if (a === null || d.a0 === null) return;
      let da = a - d.prev;
      if (da > 180) da -= 360;
      if (da < -180) da += 360;
      d.acc += da; d.prev = a;
      value = d.acc;
      if (vp.rotSnap) value = Math.round(value / vp.rotSnap) * vp.rotSnap;
    } else {
      const p = new THREE.Vector3();
      if (!vp.ray(e).intersectPlane(d.plane, p)) return;
      const inv = vp.wpMatrix.clone().invert();
      const rot = new THREE.Matrix4().extractRotation(vp.wpMatrix);
      const l = p.sub(d.p0).applyMatrix4(new THREE.Matrix4().extractRotation(inv));
      if (vp.snap) { l.x = Math.round(l.x / vp.snap) * vp.snap; l.y = Math.round(l.y / vp.snap) * vp.snap; }
      l.z = 0;
      value = l.applyMatrix4(rot);
      vp.renderer.domElement.style.cursor = 'move';
    }
    d.value = value;
    this.apply(this.deltaFor(d.type, d.axis, value));
    if (d.type !== 'plane') this.showBox(d.type, value, e, false);
  }
  up(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.vp.controls.enabled = true;
    this.vp.renderer.domElement.style.cursor = '';
    if (d.type === 'plane') {
      if (d.moved) this.commit();
      return;
    }
    if (d.moved) this.commit();
    // 放開後保留輸入框，可再輸入精確值
    this.last = { type: d.type, axis: d.axis, center: this.dragCenter.clone(), starts: this.starts };
    this.showBox(d.type, d.moved ? d.value : 0, e, true);
  }
  showBox(type, value, e, focus) {
    const r = this.vp.container.getBoundingClientRect();
    this.anchor = null;
    this.box.style.left = e.clientX - r.left + 18 + 'px';
    this.box.style.top = e.clientY - r.top - 14 + 'px';
    this.box.hidden = false;
    this.unit.textContent = type === 'move' ? 'mm' : '°';
    this.input.value = +(+value).toFixed(2);
    if (focus) { this.input.focus(); this.input.select(); }
  }
  placeBox() {}
  hideBox() { this.box.hidden = true; }
  applyTyped() {
    const v = parseFloat(this.input.value);
    if (!this.last || isNaN(v)) return this.hideBox();
    this.starts = this.last.starts;
    this.dragCenter = this.last.center;
    this.apply(this.deltaFor(this.last.type, this.last.axis, v));
    this.commit();
    this.input.select();
  }
}
