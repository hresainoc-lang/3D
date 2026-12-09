// 3D 視窗：場景、相機、格線工作平面、物件顯示、選取與操作把手
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { getGeometry } from './geom.js';
import { MoveRotateGizmo } from './gizmo.js';
import { ViewCube } from './viewcube.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

export class Viewport {
  constructor(container, doc) {
    this.container = container;
    this.doc = doc;
    this.objects = new Map();

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setClearColor(0xe9eaec);
    r.domElement.className = 'gl';
    container.appendChild(r.domElement);
    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.className = 'label-layer';
    container.appendChild(this.labelRenderer.domElement);

    this.scene = new THREE.Scene();
    this.persp = new THREE.PerspectiveCamera(45, 1, 0.5, 20000);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -20000, 20000);
    this.camera = this.persp;
    this.persp.position.set(160, -220, 170);

    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.mouseButtons = { LEFT: -1, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }; // 左鍵框選、右鍵旋轉、中鍵平移
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.15;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.camera.add(this.sun);
    this.sun.position.set(0.5, 1, 0.3);
    this.scene.add(this.persp, this.ortho);
    this.ortho.add(this.sun.clone());

    this.root = new THREE.Group(); // 文件物件
    this.overlay = new THREE.Group(); // 工具預覽
    this.scene.add(this.root, this.overlay);

    // 工作平面
    this.workplane = new THREE.Group();
    this.workplane.matrixAutoUpdate = false;
    this.scene.add(this.workplane);
    this.gridSize = 200;
    this.buildGrid();
    const axes = new THREE.AxesHelper(25);
    axes.material.depthTest = false; axes.renderOrder = 2;
    this.scene.add(axes);

    // 操作把手
    this.pivot = new THREE.Object3D();
    this.scene.add(this.pivot);
    this.tc = new TransformControls(this.camera, r.domElement);
    this.tc.setSize(0.9);
    this.scene.add(this.tc.getHelper());
    this.tc.addEventListener('dragging-changed', (e) => {
      this.controls.enabled = !e.value;
      if (e.value) this.beginGizmo();
      else this.endGizmo();
    });
    this.tc.addEventListener('objectChange', () => this.applyGizmo());
    this.gizmoMode = 'move';
    this.gizmo = new MoveRotateGizmo(this);
    this.viewcube = new ViewCube(this);
    this.showEdges = true;
    this.snap = 1;
    this.rotSnap = 15;

    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 1;

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      this.controls.update();
      this.gizmo.frame();
      r.render(this.scene, this.camera);
      this.viewcube.render();
      this.labelRenderer.render(this.scene, this.camera);
    };
    loop();
  }

  buildGrid() {
    this.workplane.traverse((o) => o.isCSS2DObject && o.element.remove());
    this.workplane.clear();
    const S = this.gridSize, h = S / 2;
    const minor = [], major = [];
    for (let v = -h; v <= h + 1e-6; v += 1) {
      const arr = Math.abs(v % 10) < 1e-6 ? major : minor;
      if (S > 400 && arr === minor && Math.abs(v % 5) > 1e-6) continue;
      arr.push(-h, v, 0, h, v, 0, v, -h, 0, v, h, 0);
    }
    const mk = (arr, color, opacity) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
      l.raycast = () => {};
      return l;
    };
    if (!this.showGrid && this.showGrid !== undefined) return;
    this.workplane.add(mk(minor, 0x5ec8e8, 0.35), mk(major, 0x2fb3de, 0.7));
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(S, S),
      new THREE.MeshBasicMaterial({ color: 0xdff1f8, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }),
    );
    plate.position.z = -0.02;
    plate.raycast = () => {};
    this.workplane.add(plate);
    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(S, S)),
      new THREE.LineBasicMaterial({ color: 0x1aa3d4 }),
    );
    border.raycast = () => {};
    this.workplane.add(border);
    // 刻度數字（每 25mm）
    const step = S >= 400 ? 50 : 25;
    for (let v = 0; v <= S + 1e-6; v += step) {
      for (const [x, y] of [[-h + v, -h - 4], [-h - 4, -h + v]]) {
        const o = new THREE.Sprite(this.numMaterial(v));
        const k = S / 200;
        o.scale.set(10 * k, 5 * k, 1);
        o.position.set(x - (x < -h ? 2 * k : 0), y - (y < -h ? 1 * k : 0), 0.3);
        o.raycast = () => {};
        this.workplane.add(o);
      }
    }
  }

  // 格線刻度數字：用貼圖精靈，會被物件遮住
  numMaterial(v) {
    this._numMats ||= new Map();
    let m = this._numMats.get(v);
    if (!m) {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#4b9fc4';
      g.font = '600 36px Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(v), 64, 34);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      m = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false });
      this._numMats.set(v, m);
    }
    return m;
  }

  setWorkplane(matrix) {
    this.workplane.matrix.copy(matrix || new THREE.Matrix4());
    this.workplane.matrixWorldNeedsUpdate = true;
    this.workplane.updateMatrixWorld(true);
  }
  get wpMatrix() { return this.workplane.matrix; }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    this.updateOrtho();
  }
  updateOrtho() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const d = this.camera.position.distanceTo(this.controls.target);
    const hh = d * Math.tan(THREE.MathUtils.degToRad(22.5));
    this.ortho.left = (-hh * w) / h; this.ortho.right = (hh * w) / h;
    this.ortho.top = hh; this.ortho.bottom = -hh;
    if (this.camera !== this.ortho) this.ortho.zoom = 1;
    this.ortho.updateProjectionMatrix();
  }
  toggleOrtho() {
    const from = this.camera, to = from === this.persp ? this.ortho : this.persp;
    to.position.copy(from.position); to.quaternion.copy(from.quaternion);
    if (to === this.ortho) { this.camera = to; this.updateOrtho(); }
    else {
      const dir = to.position.clone().sub(this.controls.target).normalize();
      const d = from.position.distanceTo(this.controls.target) / (this.ortho.zoom || 1);
      to.position.copy(this.controls.target).addScaledVector(dir, d);
      this.camera = to;
    }
    this.controls.object = to;
    this.tc.camera = to;
    return to === this.ortho;
  }

  setViewDir(v) {
    const t = this.controls.target;
    const d = Math.max(150, this.camera.position.distanceTo(t));
    const dir = v.clone().normalize();
    if (Math.abs(dir.z) > 0.999) dir.y = -0.0001 * Math.sign(dir.z || 1), dir.normalize();
    this.camera.position.copy(t).addScaledVector(dir, d);
    this.camera.lookAt(t);
    this.controls.update();
  }
  setNavMode(mode) {
    this.navMode = mode;
    const M = THREE.MOUSE;
    this.controls.mouseButtons.LEFT = mode === 'pan' ? M.PAN : mode === 'zoom' ? M.DOLLY : mode === 'orbit' ? M.ROTATE : -1;
  }
  screenshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }
  setEdges(v) { this.showEdges = v; this.sync(); }
  setWire(v) { this.wire = v; this.sync(); }

  setView(name) {
    const t = this.controls.target;
    const d = Math.max(150, this.camera.position.distanceTo(t));
    const dirs = {
      top: [0, -0.0001, 1], bottom: [0, 0.0001, -1], front: [0, -1, 0], back: [0, 1, 0],
      right: [1, 0, 0], left: [-1, 0, 0], iso: [0.6, -0.8, 0.65],
    };
    const v = new THREE.Vector3(...dirs[name]).normalize();
    this.camera.position.copy(t).addScaledVector(v, d);
    this.camera.lookAt(t);
    this.controls.update();
  }

  fit(items) {
    const box = new THREE.Box3();
    const list = items && items.length ? items : this.doc.items.filter((i) => i.visible);
    for (const it of list) {
      const o = this.objects.get(it.id);
      if (o) box.expandByObject(o.obj);
    }
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(100, 100, 30));
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, Math.max(40, size * 1.6));
    if (this.camera === this.ortho) { this.ortho.zoom = 1; this.updateOrtho(); }
    this.controls.update();
  }

  // ---------- 同步文件 → 場景 ----------
  sync() {
    const doc = this.doc;
    const sel = new Set(doc.selection);
    const alive = new Set();
    for (const it of doc.items) {
      alive.add(it.id);
      let rec = this.objects.get(it.id);
      const key = it.kind === 'body' ? it.src : it.contours;
      if (!rec || rec.key !== key) {
        if (rec) this.root.remove(rec.obj);
        rec = this.build(it);
        rec.key = key;
        this.objects.set(it.id, rec);
        this.root.add(rec.obj);
      }
      rec.item = it;
      rec.obj.matrix.fromArray(it.matrix);
      rec.obj.matrixWorldNeedsUpdate = true;
      rec.obj.visible = it.visible !== false;
      this.style(rec, it, sel.has(it.id));
    }
    for (const [id, rec] of this.objects) {
      if (!alive.has(id)) { this.root.remove(rec.obj); this.objects.delete(id); }
    }
    this.root.updateMatrixWorld(true);
    this.attachGizmo();
  }

  build(it) {
    const obj = new THREE.Group();
    obj.matrixAutoUpdate = false;
    obj.userData.id = it.id;
    if (it.kind === 'body') {
      let g;
      try { g = getGeometry(it.src); } catch (e) {
        console.error(e);
        g = { mesh: new THREE.BoxGeometry(1, 1, 1), edges: new THREE.BufferGeometry() };
      }
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const mesh = new THREE.Mesh(g.mesh, mat);
      mesh.userData.id = it.id;
      const edges = new THREE.LineSegments(g.edges, new THREE.LineBasicMaterial({ color: 0x223344, transparent: true, opacity: 0.6 }));
      edges.raycast = () => {};
      obj.add(mesh, edges);
      return { obj, mesh, edges };
    }
    // sketch
    const lineMat = new THREE.LineBasicMaterial({ color: 0x1565c0 });
    const fillMat = new THREE.MeshBasicMaterial({ color: 0x64b5f6, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
    const fills = [];
    for (const c of it.contours) {
      const pts = c.map(([x, y]) => new THREE.Vector3(x, y, 0.05));
      const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
      line.userData.id = it.id;
      obj.add(line);
      try {
        const shape = new THREE.Shape(c.map(([x, y]) => new THREE.Vector2(x, y)));
        const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), fillMat);
        fill.position.z = 0.04;
        fill.userData.id = it.id;
        fill.renderOrder = 1;
        obj.add(fill);
        fills.push(fill);
      } catch (e) { /* ignore */ }
    }
    return { obj, lineMat, fillMat, fills };
  }

  style(rec, it, selected) {
    if (it.kind === 'body') {
      const m = rec.mesh.material;
      if (it.hole) {
        m.color.set(0x9aa6b2); m.transparent = true; m.opacity = 0.35; m.depthWrite = false;
      } else {
        m.color.set(it.color || '#4f8fd6'); m.transparent = false; m.opacity = 1; m.depthWrite = true;
      }
      m.emissive.set(selected ? 0x553300 : 0x000000);
      rec.edges.material.color.set(selected ? 0xff8c00 : 0x223344);
      rec.edges.material.opacity = selected ? 1 : 0.55;
      rec.edges.visible = this.showEdges || selected || !!this.wire;
      m.wireframe = !!this.wire;
      m.needsUpdate = true;
    } else {
      rec.lineMat.color.set(selected ? 0xff8c00 : 0x1565c0);
      rec.fillMat.color.set(selected ? 0xffb74d : 0x64b5f6);
    }
  }

  // ---------- 拾取 ----------
  ndc(ev) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
  }
  ray(ev) {
    this.raycaster.setFromCamera(this.ndc(ev), this.camera);
    return this.raycaster.ray;
  }
  pick(ev, { bodies = true, sketches = true, exclude = null } = {}) {
    this.raycaster.setFromCamera(this.ndc(ev), this.camera);
    const targets = [];
    for (const [id, rec] of this.objects) {
      if (!rec.obj.visible || (exclude && exclude.has(id))) continue;
      if (rec.item.kind === 'body' && bodies) targets.push(rec.mesh);
      if (rec.item.kind === 'sketch' && sketches) targets.push(...rec.fills);
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (!hits.length) return null;
    // 草圖優先於其所在平面上的實體
    let h = hits[0];
    const sk = hits.find((x) => this.doc.get(x.object.userData.id)?.kind === 'sketch');
    if (sk && sk.distance - h.distance < 0.5) h = sk;
    const item = this.doc.get(h.object.userData.id);
    let normal = null;
    if (h.face) normal = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
    return { item, point: h.point.clone(), normal, face: h.face, faceIndex: h.faceIndex, object: h.object };
  }
  // 與工作平面相交，回傳世界座標
  pickPlane(ev, matrix = this.wpMatrix) {
    const ray = this.ray(ev);
    const n = new THREE.Vector3(0, 0, 1).transformDirection(matrix);
    const o = new THREE.Vector3().setFromMatrixPosition(matrix);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, o);
    const p = new THREE.Vector3();
    return ray.intersectPlane(plane, p) ? p : null;
  }

  // ---------- 操作把手 ----------
  setGizmoMode(mode) {
    this.gizmoMode = mode;
    this.attachGizmo();
  }
  attachGizmo() {
    if (this.tc.dragging || this.gizmo.drag) return;
    const items = this.doc.selected().filter((i) => !i.locked);
    const off = !items.length || !this.gizmoMode || this.gizmoSuspended;
    const box = off ? null : this.worldBox(items);
    if (off || box.isEmpty()) { this.tc.detach(); this.gizmo.update(null); return; }
    const c = box.getCenter(new THREE.Vector3());
    if (true) {
      this.tc.detach();
      this.gizmo.update(c);
      return;
    }
    this.gizmo.update(null);
    this.pivot.position.copy(c);
    this.pivot.scale.set(1, 1, 1);
    if (items.length === 1) {
      const m = new THREE.Matrix4().fromArray(items[0].matrix);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      m.decompose(p, q, s);
      this.pivot.quaternion.copy(q);
    } else this.pivot.quaternion.identity();
    this.pivot.updateMatrixWorld(true);
    this.tc.setMode('scale');
    this.tc.setSpace(items.length === 1 ? 'local' : 'world');
    this.tc.setScaleSnap(null);
    this.tc.attach(this.pivot);
  }
  beginGizmo() {
    this.pivotStart = this.pivot.matrixWorld.clone();
    this.pivotStartInv = this.pivotStart.clone().invert();
    this.dragItems = this.doc.selected().filter((i) => !i.locked).map((it) => ({ it, start: new THREE.Matrix4().fromArray(it.matrix) }));
  }
  applyGizmo() {
    if (!this.dragItems) return;
    this.pivot.updateMatrixWorld(true);
    const delta = this.pivot.matrixWorld.clone().multiply(this.pivotStartInv);
    for (const { it, start } of this.dragItems) {
      const rec = this.objects.get(it.id);
      if (!rec) continue;
      rec.obj.matrix.copy(delta).multiply(start);
      rec.obj.matrixWorldNeedsUpdate = true;
    }
    this.onGizmoChange?.();
  }
  endGizmo() {
    if (!this.dragItems) return;
    for (const { it } of this.dragItems) {
      const rec = this.objects.get(it.id);
      if (rec) this.doc.replace(it.id, { matrix: rec.obj.matrix.toArray() });
    }
    this.dragItems = null;
    this.doc.commit();
  }

  // ---------- 標籤 ----------
  label(text, pos, cls = 'tag') {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.copy(pos);
    return o;
  }

  worldBox(items) {
    const box = new THREE.Box3();
    for (const it of items) {
      const o = this.objects.get(it.id);
      if (o && it.kind === 'body') { o.obj.updateMatrixWorld(true); box.expandByObject(o.mesh, true); }
      else if (o) box.expandByObject(o.obj);
    }
    return box;
  }
}
