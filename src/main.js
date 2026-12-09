// 主程式：介面、選單、屬性面板、快捷鍵
import * as THREE from 'three';
import { initGeom, PRIMS, PARAM_LABELS, settings, getGeometry, getManifold, textContours } from './geom.js';
import { Doc, PALETTE } from './doc.js';
import { Viewport } from './viewport.js';
import { Ops } from './ops.js';
import { Tools, PlaceTool, SketchTool, MeasureTool, PressPullTool, WorkplaneTool, SnapTool, sketchContours } from './tools.js';
import { ICONS } from './icons.js';
import { exportSTL, exportOBJ, importMesh, download, pickFile } from './io.js';

const $ = (s) => document.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(c));
  return e;
};
const fmt = (v, d = 2) => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(d));

// ---------------- UI 輔助 ----------------
const ui = {
  toast(msg, err = false) {
    const t = h('div', { class: 'toast' + (err ? ' err' : '') }, msg);
    $('#toasts').append(t);
    setTimeout(() => t.remove(), 3300);
  },
  hint(text) { $('#hint').textContent = text; },
  setActiveTool(id) {
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
    document.querySelectorAll('.tgroup').forEach((g) => g.querySelector('.tmain').classList.toggle('active', !!g.querySelector(`[data-tool="${id}"]`) && id !== 'select'));
  },
  // 非強制對話框：可邊調整邊旋轉視角
  form(title, fields, { help, okText = '確定', wide = false } = {}) {
    return new Promise((resolve) => {
      const dlg = $('#dialog');
      dlg.className = wide ? 'wide' : '';
      dlg.innerHTML = '';
      dlg.hidden = false;
      const vals = {};
      const inputs = {};
      const fire = () => fields.forEach((f) => f.onInput?.(vals[f.key], vals));
      dlg.append(h('h4', {}, title));
      if (help) dlg.append(h('p', { class: 'help' }, help));
      for (const f of fields) {
        vals[f.key] = f.value;
        let inp;
        if (f.type === 'select') {
          inp = h('select', {}, f.options.map(([v, t]) => h('option', { value: v, selected: v === f.value }, t)));
          inp.onchange = () => { vals[f.key] = inp.value; fire(); };
        } else if (f.type === 'checkbox') {
          inp = h('input', { type: 'checkbox', checked: !!f.value, style: 'flex:none' });
          inp.onchange = () => { vals[f.key] = inp.checked; fire(); };
        } else if (f.type === 'textarea') {
          inp = h('textarea', { rows: 2 });
          inp.value = f.value;
          inp.oninput = () => { vals[f.key] = inp.value; fire(); };
        } else {
          inp = h('input', { type: f.type || 'number', step: f.step || 'any', value: f.value });
          inp.oninput = () => { vals[f.key] = f.type === 'text' ? inp.value : parseFloat(inp.value); if (f.type === 'text' || !isNaN(vals[f.key])) fire(); };
        }
        inputs[f.key] = inp;
        dlg.append(h('div', { class: 'row' }, h('label', {}, f.label), inp));
      }
      const close = (v) => {
        dlg.hidden = true; dlg.innerHTML = '';
        document.removeEventListener('keydown', onKey, true);
        resolve(v);
      };
      const onKey = (ev) => {
        if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); close(null); }
        if (ev.key === 'Enter' && ev.target.tagName !== 'TEXTAREA') { ev.stopPropagation(); ev.preventDefault(); close({ ...vals }); }
      };
      document.addEventListener('keydown', onKey, true);
      dlg.append(h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => close(null) }, '取消'),
        okText ? h('button', { class: 'btn primary', onclick: () => close({ ...vals }) }, okText) : null));
      fire();
      const first = dlg.querySelector('input,select,textarea');
      first?.focus(); first?.select?.();
      ui._close = () => close(null);
    });
  },
};

// ---------------- 啟動 ----------------
const doc = new Doc();
{
  const c = document.createElement('canvas');
  if (!(c.getContext('webgl2') || c.getContext('webgl'))) {
    $('#loading').textContent = '這台電腦的瀏覽器無法顯示 3D（WebGL 未開啟）。請改用新版 Chrome／Edge，或在瀏覽器設定中開啟「使用硬體加速」。';
    throw new Error('WebGL unavailable');
  }
}
const vp = new Viewport($('#viewport'), doc);
const ops = new Ops(doc, vp, ui);
const app = { doc, vp, ops, ui };
vp.app = app;
app.expandGroup = (ids) => {
  const gs = new Set(ids.map((id) => doc.get(id)?.group).filter(Boolean));
  return [...new Set([...ids, ...doc.items.filter((i) => i.group && gs.has(i.group)).map((i) => i.id)])];
};
const tools = new Tools(app);
app.tools = tools;
let clipboard = [];

await initGeom();
$('#loading').remove();

const thumbs = makeThumbs();
buildToolbar();
buildNavbar();
buildGridPanel();
$('#sidetoggle').onclick = () => { const c = $('#side').classList.toggle('collapsed'); $('#sidetoggle').textContent = c ? '‹' : '›'; };
doc.on((reason) => {
  if (reason === 'change') vp.sync();
  else vp.sync();
  renderProps();
  renderOutliner();
});
vp.onGizmoChange = () => renderProps(true);

// 還原自動存檔
try {
  const saved = localStorage.getItem('edu3d-autosave');
  if (saved) {
    const j = JSON.parse(saved);
    if (j.items?.length) { doc.load(j); doc.history = [doc.snapshot()]; doc.hIndex = 0; ui.toast('已還原上次未完成的作品（檔案 → 新專案 可清空）'); }
  }
} catch (e) { console.warn(e); }
vp.sync();
renderProps(); renderOutliner();
tools.select();
vp.setView('iso');
if (doc.items.length) vp.fit();

// ---------------- 縮圖 ----------------
function makeThumbs() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(128, 128);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2));
  const d = new THREE.DirectionalLight(0xffffff, 1.8); d.position.set(1, -2, 3); scene.add(d);
  const cam = new THREE.PerspectiveCamera(30, 1, 1, 1000);
  const out = {};
  const mat = new THREE.MeshStandardMaterial({ color: 0x80868c, roughness: 0.6 });
  for (const kind of Object.keys(PRIMS)) {
    const g = getGeometry({ type: 'prim', kind, params: { ...PRIMS[kind].params } });
    const m = new THREE.Mesh(g.mesh, mat);
    const e = new THREE.LineSegments(g.edges, new THREE.LineBasicMaterial({ color: 0x33383d }));
    scene.add(m, e);
    const box = new THREE.Box3().setFromObject(m);
    const c = box.getCenter(new THREE.Vector3());
    const s = box.getSize(new THREE.Vector3()).length();
    cam.position.copy(c).add(new THREE.Vector3(0.75, -1.1, 0.8).normalize().multiplyScalar(s * 1.75));
    cam.lookAt(c);
    r.render(scene, cam);
    out[kind] = r.domElement.toDataURL();
    scene.remove(m, e);
  }
  r.dispose();
  return out;
}

// ---------------- 工具列（123D 風格：主圖示 + 浮出子工具列） ----------------
function icon(k) { const sp = h('span', { class: 'ico' }); sp.innerHTML = ICONS[k] || ''; return sp; }
function ti(k, title, fn, tool) { const b = h('button', { class: 'ti', title, onclick: (e) => { e.stopPropagation(); closeFlyouts(); fn(); } }, k.startsWith('data:') ? h('img', { src: k }) : icon(k)); if (tool) b.dataset.tool = tool; return b; }
function SEP() { return h('span', { class: 'fsep' }); }
function closeFlyouts() { document.querySelectorAll('.tgroup.open').forEach((g) => g.classList.remove('open')); }
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.tgroup, .appmenu')) { closeFlyouts(); $('.appmenu')?.classList.remove('open'); } });
function flyGroup(k, label, items) {
  const g = h('div', { class: 'tgroup' });
  const main = h('button', { class: 'tmain', title: label }, icon(k), h('span', { class: 'caret' }));
  const fly = h('div', { class: 'fly' }, h('span', { class: 'flylabel' }, label), ...items);
  let t;
  g.onmouseenter = () => { clearTimeout(t); t = setTimeout(() => { closeFlyouts(); g.classList.add('open'); }, 120); };
  g.onmouseleave = () => { clearTimeout(t); t = setTimeout(() => g.classList.remove('open'), 350); };
  main.onclick = (e) => { e.stopPropagation(); const o = g.classList.contains('open'); closeFlyouts(); if (!o) g.classList.add('open'); };
  g.append(main, fly);
  return g;
}
function single(k, title, fn, tool) { const b = ti(k, title, fn, tool); b.classList.add('tmain'); return b; }

function buildToolbar() {
  const T = $('#tools');
  const prim = (k) => ti(thumbs[k], PRIMS[k].name, () => tools.set(new PlaceTool(tools, k, {})), 'prim-' + k);
  T.append(
    single('undo', '復原 (Ctrl+Z)', () => doc.undo()),
    single('redo', '重做 (Ctrl+Y)', () => doc.redo()),
    h('span', { class: 'tsep' }),
    flyGroup('transform', '變換', [
      ti('move', '移動／旋轉 (T)', () => setGizmo('move')),
      ti('align', '對齊', alignDialog),
      SEP(),
      ti('scale', '縮放 (S)', () => setGizmo('scale')),
      ti('drop', '落到工作平面 (D)', () => ops.drop()),
      ti('ruler', '量測 (M)', () => tools.set(new MeasureTool(tools)), 'measure'),
      ti('snap', '吸附（面貼面）', () => tools.set(new SnapTool(tools)), 'snap'),
    ]),
    h('span', { class: 'tsep' }),
    flyGroup('prims', '基本體', [
      ...['box', 'sphere', 'cylinder', 'cone', 'torus', 'wedge', 'prism', 'pyramid', 'hemisphere', 'roundbox', 'tube', 'star'].map(prim),
      SEP(),
      ti('rect', '矩形草圖', () => startSketch('rect'), 'sketch-rect'),
      ti('circle', '圓形草圖', () => startSketch('circle'), 'sketch-circle'),
      ti('ellipse', '橢圓草圖', () => startSketch('ellipse'), 'sketch-ellipse'),
      ti('polygon', '多邊形草圖', () => startSketch('polygon'), 'sketch-polygon'),
    ]),
    flyGroup('sketch', '草圖', [
      ti('rect', '矩形', () => startSketch('rect'), 'sketch-rect'),
      ti('circle', '圓形', () => startSketch('circle'), 'sketch-circle'),
      ti('ellipse', '橢圓', () => startSketch('ellipse'), 'sketch-ellipse'),
      ti('polygon', '正多邊形', () => startSketch('polygon'), 'sketch-polygon'),
      SEP(),
      ti('polyline', '多段線', () => startSketch('polyline'), 'sketch-polyline'),
      ti('spline', '雲形線（曲線）', () => startSketch('spline'), 'sketch-spline'),
      ti('slot', '長槽孔', () => startSketch('slot'), 'sketch-slot'),
      SEP(),
      ti('offset', '偏移草圖', offsetDialog),
    ]),
    flyGroup('construct', '構造', [
      ti('extrude', '擠出 (X)', extrudeDialog),
      ti('sweep', '掃掠（剖面沿路徑）', () => ops.sweep()),
      ti('revolve', '旋轉成形', revolveDialog),
      ti('loft', '斷面混成（多個剖面相連）', () => ops.loft()),
    ]),
    flyGroup('modify', '修改', [
      ti('presspull', '推拉 (P)', () => tools.set(new PressPullTool(tools)), 'presspull'),
      ti('split', '分割實體（平面切割）', splitDialog),
      ti('shell', '薄殼（挖空）', shellDialog),
      SEP(),
      ti('fillet', '圓角（整體）', roundDialog),
      ti('chamfer', '倒角（整體）', chamferDialog),
      ti('smooth', '平滑化', smoothDialog),
      SEP(),
      ti('hull', '凸包', () => ops.hull()),
      ti('decompose', '拆分零件', () => ops.decompose()),
    ]),
    flyGroup('pattern', '陣列', [
      ti('rectpattern', '矩形（直線）陣列', linearArrayDialog),
      ti('circpattern', '環形陣列', circularArrayDialog),
      ti('mirror', '鏡射', mirrorDialog),
    ]),
    flyGroup('group', '分組', [
      ti('group', '群組 (Ctrl+G)', () => ops.groupItems()),
      ti('ungroup', '取消群組 (Ctrl+Shift+G)', () => ops.ungroup()),
      ti('decompose', '取消全部群組', () => ops.ungroupAll()),
    ]),
    flyGroup('combine', '合併', [
      ti('union', '合併（聯集）', () => ops.boolean('union')),
      ti('subtract', '減去（第一個選的減去其他）', () => ops.boolean('subtract')),
      ti('intersect', '交集', () => ops.boolean('intersect')),
      SEP(),
      ti('hole', '設為孔洞／實心 (H)', () => ops.toggleHole()),
      ti('holegroup', '挖除孔洞（實心合併、孔洞挖掉）', () => ops.group()),
    ]),
    single('ruler', '量測 (M)', () => tools.set(new MeasureTool(tools)), 'measure'),
    single('text', '文字（支援中文）', textDialog),
    single('snap', '吸附（面貼面）', () => tools.set(new SnapTool(tools)), 'snap'),
    h('span', { class: 'tsep' }),
    flyGroup('material', '材質', PALETTE.map((c) => h('button', { class: 'ti swatch', title: c, style: `--c:${c}`, onclick: () => { const b = ops.bodies(); if (!b.length) return ui.toast('請先選取物件'); b.forEach((it) => doc.replace(it.id, { color: c, hole: false })); doc.commit(); } }))),
    flyGroup('workplane', '工作平面', [
      ti('workplane', '點選表面設為工作平面', () => tools.set(new WorkplaneTool(tools)), 'workplane'),
      h('button', { class: 'ti txt', onclick: () => setPlane('xy') }, '地面'),
      h('button', { class: 'ti txt', onclick: () => setPlane('xz') }, '正面'),
      h('button', { class: 'ti txt', onclick: () => setPlane('yz') }, '側面'),
    ]),
  );
  // 左上：應用程式選單
  const am = $('.appmenu');
  const list = h('div', { class: 'amlist' });
  const it = (t, fn, k) => h('button', { onclick: () => { am.classList.remove('open'); fn(); } }, t, k ? h('span', { class: 'kbd' }, k) : null);
  list.append(
    it('新建專案', newProject), it('開啟專案…', openProject, 'Ctrl+O'), it('儲存專案', saveProject, 'Ctrl+S'), h('hr'),
    it('匯入 STL / OBJ…', importFile), it('匯出 STL（全部合併）', () => doExport('stl', false)), it('匯出 STL（只匯出選取的）', () => doExport('stl', true)), it('匯出 OBJ', () => doExport('obj', false)),
    it('擷取畫面（PNG）', screenshot), h('hr'),
    it('範例：名牌鑰匙圈', () => loadSample('keychain')), it('範例：花瓶（旋轉成形）', () => loadSample('vase')), h('hr'),
    it('使用說明', helpDialog), it('檢查更新／版本', aboutDialog));
  am.append(list);
  am.querySelector('.amhead').onclick = (e) => { e.stopPropagation(); am.classList.toggle('open'); };
  $('#helpbtn').onclick = helpDialog;
}

function buildNavbar() {
  const nb = h('div', { class: 'navbar' });
  const modes = {};
  const mode = (k, title, m) => { const b = ti(k, title, () => { const on = vp.navMode !== m; vp.setNavMode(on ? m : null); Object.values(modes).forEach((x) => x.classList.remove('on')); if (on) b.classList.add('on'); }); modes[m] = b; return b; };
  const toggle = (k, title, get, set) => { const b = ti(k, title, () => { set(!get()); b.classList.toggle('on', get()); }); b.classList.toggle('on', get()); return b; };
  nb.append(
    mode('pan', '平移（左鍵拖曳平移）', 'pan'),
    mode('orbit', '環轉（左鍵拖曳旋轉視角）', 'orbit'),
    mode('zoom', '縮放（左鍵拖曳縮放）', 'zoom'),
    h('hr'),
    ti('fit', '全部顯示 (F)', () => vp.fit(doc.selected().length ? doc.selected() : null)),
    toggle('persp', '透視／正交投影', () => vp.camera === vp.ortho, () => vp.toggleOrtho()),
    h('hr'),
    toggle('edges', '顯示邊線', () => vp.showEdges, (v) => vp.setEdges(v)),
    toggle('eye', '線框模式', () => !!vp.wire, (v) => vp.setWire(v)),
    toggle('grid', '顯示格線', () => vp.showGrid !== false, (v) => { vp.showGrid = v; vp.buildGrid(); }),
    h('hr'),
    ti('camera', '擷取畫面', screenshot),
  );
  $('#viewport').append(nb);
}
function buildGridPanel() {
  const sel = (vals, cur, fn) => { const s = h('select', {}, vals.map(([v, t]) => h('option', { value: v, selected: v === cur }, t))); s.onchange = () => fn(+s.value); return s; };
  const p = h('div', { class: 'gridpanel' },
    h('div', { class: 'gphead' }, '編輯網格'),
    h('div', { class: 'gprow' },
      h('label', {}, sel([['0', '關'], ['0.1', '0.1'], ['0.5', '0.5'], ['1', '1'], ['2', '2'], ['5', '5'], ['10', '10']], '1', (v) => { vp.snap = v; }), h('small', {}, '線性吸附 mm')),
      h('label', {}, sel([['0', '關'], ['1', '1'], ['5', '5'], ['15', '15'], ['45', '45'], ['90', '90']], '15', (v) => { vp.rotSnap = v; }), h('small', {}, '角度吸附 °'))),
    h('div', { class: 'gprow' },
      h('label', {}, sel([['150', '150'], ['200', '200'], ['256', '256'], ['300', '300'], ['500', '500']], '200', (v) => { vp.gridSize = v; vp.buildGrid(); }), h('small', {}, '平台 mm')),
      h('label', {}, sel([['24', '低'], ['48', '中'], ['96', '高']], '48', (v) => { settings.segments = v; ui.toast('之後新增的曲面會使用新的精細度'); }), h('small', {}, '曲面精細度'))),
  );
  $('#viewport').append(p);
}
function screenshot() {
  const a = h('a', { href: vp.screenshot(), download: ($('#docname').value || '作品') + '.png' });
  document.body.append(a); a.click(); a.remove();
}
async function alignDialog() {
  if (doc.selection.length < 2) return ui.toast('對齊需要先選取 2 個以上物件');
  const r = await ui.form('對齊', [
    { key: 'axis', label: '方向', type: 'select', value: 'x', options: [['x', 'X（左右）'], ['y', 'Y（前後）'], ['z', 'Z（上下）']] },
    { key: 'mode', label: '對齊到', type: 'select', value: 'center', options: [['min', '最小（左／前／底）'], ['center', '置中'], ['max', '最大（右／後／頂）']] },
  ]);
  if (r) ops.align(r.axis, r.mode);
}
async function offsetDialog() {
  if (!ops.sketches().length) return ui.toast('請先選取草圖');
  const r = await ui.form('偏移草圖', [{ key: 'd', label: '距離 (mm)，負值向內', value: 2 }]);
  if (r && r.d) ops.offsetSketch(r.d);
}
async function chamferDialog() {
  if (!ops.need(1)) return;
  const r = await ui.form('倒角（整體）', [{ key: 'r', label: '倒角大小 (mm)', value: 1 }], { help: '整個物件外擴一層斜角（尺寸會變大）。適合簡單形體。' });
  if (r && r.r > 0) ops.chamferOver(r.r);
}
function aboutDialog() {
  ui.form('關於', [], { okText: null, help: `版本 ${__APP_VERSION__}。網頁版開啟時會自動載入最新版本；下載版（Windows）啟動時會自動檢查 GitHub 上的新版本並更新。` });
}

function setGizmo(mode) {
  tools.select();
  vp.setGizmoMode('move');
  ui.toast(mode === 'scale' ? '縮放：拖曳彩色小方塊改變該方向尺寸，灰色方塊等比縮放；點一下可直接輸入數值' : '移動／旋轉：拖曳箭頭移動、拖曳圓環旋轉；點一下把手可直接輸入數值');
}
function setPlane(which) {
  const m = new THREE.Matrix4();
  if (which === 'xz') m.makeRotationX(Math.PI / 2);
  if (which === 'yz') m.makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
  vp.setWorkplane(m);
  ui.toast('工作平面：' + { xy: '地面', xz: '正面', yz: '側面' }[which]);
}
function startSketch(type) {
  const opts = {};
  if (type === 'polygon') {
    ui.form('正多邊形', [{ key: 'n', label: '邊數', value: 6, step: 1 }]).then((r) => { if (r) tools.set(new SketchTool(tools, type, { sides: Math.max(3, Math.round(r.n)) })); });
    return;
  }
  if (type === 'slot') {
    ui.form('長槽孔', [{ key: 'w', label: '槽寬 (mm)', value: 6 }]).then((r) => { if (r) tools.set(new SketchTool(tools, type, { width: r.w })); });
    return;
  }
  tools.set(new SketchTool(tools, type, opts));
}

// ---------------- 對話框 ----------------
async function textDialog() {
  const r = await ui.form('3D 文字', [
    { key: 'text', label: '文字內容', type: 'textarea', value: '你好 3D' },
    { key: 'font', label: '字型', type: 'select', value: '"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif', options: [
      ['"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif', '黑體（預設）'],
      ['"Noto Serif TC","PMingLiU","MingLiU",serif', '明體'],
      ['"DFKai-SB","BiauKai","Kaiti TC",serif', '楷體'],
      ['Arial,Helvetica,sans-serif', 'Arial'],
      ['"Arial Black",Impact,sans-serif', 'Arial Black'],
      ['"Comic Sans MS",cursive', 'Comic Sans'],
      ['"Courier New",monospace', 'Courier'],
    ] },
    { key: 'bold', label: '粗體', type: 'checkbox', value: true },
    { key: 'size', label: '字高 (mm)', value: 10 },
    { key: 'depth', label: '厚度 (mm)', value: 3 },
  ], { help: '使用電腦上安裝的字型，可輸入中文。建立後可在屬性面板修改。' });
  if (!r || !r.text.trim()) return;
  tools.set(new PlaceTool(tools, 'text', {}, { text: r.text, font: r.font, bold: r.bold, size: r.size, depth: r.depth }));
}

function previewer() {
  const group = new THREE.Group();
  vp.overlay.add(group);
  const mat = new THREE.MeshStandardMaterial({ color: 0x43a047, transparent: true, opacity: 0.55 });
  return {
    show(results, color) {
      group.clear();
      mat.color.set(color);
      for (const r of results) {
        try {
          const g = getGeometry(r.src);
          const m = new THREE.Mesh(g.mesh, mat);
          m.matrixAutoUpdate = false;
          m.matrix.fromArray(r.matrix);
          m.raycast = () => {};
          group.add(m);
        } catch (e) { console.warn(e); }
      }
    },
    done() { group.removeFromParent(); },
  };
}
const modeOpts = [['new', '建立新實體'], ['join', '與接觸的實體合併'], ['cut', '從實體中切除（挖洞）']];
const modeColor = (m) => (m === 'cut' ? 0xe53935 : m === 'join' ? 0x1e88e5 : 0x43a047);

async function extrudeDialog() {
  if (!ops.sketches().length) return ui.toast('請先選取草圖（同一平面的多個草圖會一起擠出，內部的形狀會變成孔）');
  tools.select();
  vp.gizmoSuspended = true; vp.attachGizmo();
  const pv = previewer();
  const upd = (_, v) => { try { pv.show(ops.buildFromSketch('extrude', { height: v.height || 0.01, taper: v.taper / 100, twist: v.twist }, v.mode, v.keep, true), modeColor(v.mode)); } catch (e) { console.warn(e); } };
  const r = await ui.form('擠出', [
    { key: 'height', label: '高度 (mm，負值反向)', value: 10, onInput: upd },
    { key: 'taper', label: '頂面縮放 (%)', value: 100, onInput: upd },
    { key: 'twist', label: '扭轉角度 (°)', value: 0, onInput: upd },
    { key: 'mode', label: '方式', type: 'select', value: 'new', options: modeOpts, onInput: upd },
    { key: 'keep', label: '保留草圖（隱藏）', type: 'checkbox', value: false },
  ]);
  pv.done();
  vp.gizmoSuspended = false;
  if (r && r.height) ops.buildFromSketch('extrude', { height: r.height, taper: r.taper / 100, twist: r.twist }, r.mode, r.keep);
  vp.attachGizmo();
}
async function revolveDialog() {
  if (!ops.sketches().length) return ui.toast('請先選取要旋轉的草圖（剖面）');
  tools.select();
  vp.gizmoSuspended = true; vp.attachGizmo();
  const pv = previewer();
  const upd = (_, v) => { try { pv.show(ops.buildFromSketch('revolve', { axis: v.axis, angle: v.angle }, v.mode, v.keep, true), modeColor(v.mode)); } catch (e) { console.warn(e); } };
  const r = await ui.form('旋轉成形', [
    { key: 'axis', label: '旋轉軸', type: 'select', value: 'left', options: [['left', '草圖最左邊（垂直軸）'], ['bottom', '草圖最下方（水平軸）'], ['planeY', '平面原點 Y 軸'], ['planeX', '平面原點 X 軸']], onInput: upd },
    { key: 'angle', label: '角度 (°)', value: 360, onInput: upd },
    { key: 'mode', label: '方式', type: 'select', value: 'new', options: modeOpts, onInput: upd },
    { key: 'keep', label: '保留草圖（隱藏）', type: 'checkbox', value: false },
  ], { help: '畫出物體的「半邊剖面」，再繞軸旋轉。做花瓶、杯子時，建議先把工作平面切到「正面」。' });
  pv.done();
  vp.gizmoSuspended = false;
  if (r && r.angle) ops.buildFromSketch('revolve', { axis: r.axis, angle: Math.min(360, r.angle) }, r.mode, r.keep);
  vp.attachGizmo();
}
async function mirrorDialog() {
  if (!ops.need(1)) return;
  const r = await ui.form('鏡射', [{ key: 'axis', label: '鏡射方向', type: 'select', value: 'x', options: [['x', '左右翻轉（X）'], ['y', '前後翻轉（Y）'], ['z', '上下翻轉（Z）']] }, { key: 'copy', label: '保留原物件（複製一份）', type: 'checkbox', value: false }]);
  if (!r) return;
  if (r.copy) ops.duplicate([0, 0, 0]);
  ops.mirror(r.axis);
}
async function linearArrayDialog() {
  if (!doc.selection.length) return ui.toast('請先選取物件');
  const r = await ui.form('直線陣列', [
    { key: 'n', label: '總數量', value: 3, step: 1 },
    { key: 'dx', label: 'X 間距 (mm)', value: 25 }, { key: 'dy', label: 'Y 間距 (mm)', value: 0 }, { key: 'dz', label: 'Z 間距 (mm)', value: 0 },
    { key: 'merge', label: '合併成一個實體', type: 'checkbox', value: false },
  ]);
  if (r) ops.arrayLinear(Math.max(1, Math.round(r.n)), r.dx, r.dy, r.dz, r.merge);
}
async function circularArrayDialog() {
  if (!doc.selection.length) return ui.toast('請先選取物件');
  const r = await ui.form('環形陣列（繞 Z 軸）', [
    { key: 'n', label: '總數量', value: 6, step: 1 },
    { key: 'a', label: '總角度 (°)', value: 360 },
    { key: 'cx', label: '中心 X', value: 0 }, { key: 'cy', label: '中心 Y', value: 0 },
    { key: 'merge', label: '合併成一個實體', type: 'checkbox', value: false },
  ], { help: '物件會繞著 (中心X, 中心Y) 的垂直軸複製。先把物件移離中心，例如做齒輪、花瓣。' });
  if (r) ops.arrayCircular(Math.max(1, Math.round(r.n)), r.a, r.cx, r.cy, r.merge);
}
async function roundDialog() {
  if (!ops.need(1)) return;
  const r = await ui.form('圓角化', [{ key: 'r', label: '圓角半徑 (mm)', value: 1 }], { help: '整個物件外擴一層圓角（尺寸會變大 2×半徑）。適合方塊、鑰匙圈等簡單形體；複雜物件會較慢。' });
  if (r && r.r > 0) ops.roundOver(r.r);
}
async function smoothDialog() {
  if (!ops.need(1)) return;
  const r = await ui.form('平滑化', [{ key: 'lv', label: '平滑等級 (1~3)', value: 2, step: 1 }], { help: '把稜角變成圓潤曲面，適合做卡通造型、公仔。' });
  if (r) ops.smooth(Math.min(3, Math.max(1, Math.round(r.lv))));
}
async function shellDialog() {
  if (!ops.need(1)) return;
  const r = await ui.form('薄殼（挖空）', [{ key: 't', label: '壁厚 (mm)', value: 2 }], { help: '把實心物件挖成空心殼。若需要開口（例如杯子），再用「平面切割」或疊一個孔洞去切。' });
  if (r && r.t > 0) ops.shell(r.t);
}
async function splitDialog() {
  const b = ops.need(1);
  if (!b) return;
  const box = vp.worldBox(b);
  const c = box.getCenter(new THREE.Vector3());
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xe53935, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
  vp.overlay.add(plane);
  const size = box.getSize(new THREE.Vector3()).length() * 1.2;
  const upd = (_, v) => {
    plane.scale.set(size, size, 1);
    plane.position.copy(c); plane.rotation.set(0, 0, 0);
    if (v.axis === 'x') { plane.rotation.y = Math.PI / 2; plane.position.x = v.off; }
    if (v.axis === 'y') { plane.rotation.x = Math.PI / 2; plane.position.y = v.off; }
    if (v.axis === 'z') plane.position.z = v.off;
  };
  const r = await ui.form('平面切割', [
    { key: 'axis', label: '切割面垂直於', type: 'select', value: 'z', options: [['z', 'Z 軸（水平切）'], ['x', 'X 軸'], ['y', 'Y 軸']], onInput: (a, v) => { const k = 'xyz'.indexOf(a); v.off = fmt(c.getComponent(k)); offInput().value = v.off; upd(a, v); } },
    { key: 'off', label: '位置 (mm)', value: fmt(c.z), onInput: upd },
    { key: 'keep', label: '保留', type: 'select', value: 'both', options: [['both', '兩半都保留'], ['pos', '只留正方向（上／右／後）'], ['neg', '只留負方向']] },
  ]);
  plane.removeFromParent();
  if (r) ops.split(r.axis, r.off, r.keep);
}
const offInput = () => document.querySelectorAll('#dialog input')[0];

function helpDialog() {
  const rows = [
    ['滑鼠', '左鍵點選：選取（Shift 多選）・左鍵拖曳空白處：框選（左→右＝完全框住才選，右→左＝碰到就選）・拖曳物件：在平面上移動・右鍵拖曳：旋轉視角・中鍵拖曳：平移・滾輪：縮放・右上方塊：切換視角'],
    ['移動／旋轉', '選取物件後會出現把手：拖曳彩色箭頭沿軸移動，拖曳圓環（或上面的小球）旋轉。放開後旁邊會出現輸入框，可輸入精確的 mm 或角度再按 Enter。'],
    ['縮放', '箭頭末端的彩色小方塊：拖曳改變該方向的尺寸；灰色方塊：等比縮放（%）。'],
    ['鍵盤輸入數值', '滑鼠停在任何把手上直接打數字（例如 45），再按 Enter：箭頭＝移動距離 mm、圓環＝旋轉角度、彩色方塊＝新尺寸 mm、灰色方塊＝百分比。放置基本體時左上角會出現尺寸／位置欄，直接打數字、Tab 換欄、Enter 放置。畫草圖時可輸入起點 X/Y，再輸入寬/高、半徑或長度/角度，Enter 確定。'],
    ['基本流程', '① 放基本形體 → ② 用把手或屬性面板調整位置／尺寸 → ③ 組合（聯集、減去）→ ④ 匯出 STL 去切片列印'],
    ['草圖建模', '用「草圖」在格線或實體表面上畫形狀，選取草圖後按「建構 → 擠出」或「旋轉成形」。同一平面中，大圖形裡的小圖形會自動變成孔。'],
    ['孔洞', '把物件設為孔洞（H），與其他物件一起選取後按「合併 → 挖除孔洞」，孔洞部分就會被挖掉（類似 Tinkercad）。'],
    ['分組', '群組（Ctrl+G）讓多個零件一起移動，仍可取消群組（Ctrl+Shift+G）。'],
    ['推拉面', '點選實體上任一平面，輸入距離：正值往外長、負值往內挖（類似 123D 的 Press/Pull）。'],
    ['工作平面', '點選實體表面，可在斜面或側面上繼續放形體、畫草圖。'],
    ['快捷鍵', 'T 移動／旋轉・S 縮放・D 落地・H 孔洞・F 全部顯示・M 量測・P 推拉・X 擠出・Del 刪除'],
    ['', 'Ctrl+Z 復原・Ctrl+Y 重做・Ctrl+C/V 複製貼上・Ctrl+D 原地複製・Ctrl+G 群組・Ctrl+S 存檔・Esc 取消'],
    ['存檔', '作品會自動暫存在瀏覽器中。要交作業或換電腦請用「檔案 → 儲存專案」（.json），列印請匯出 STL。'],
  ];
  ui.form('使用說明', [], { wide: true, okText: null, help: '' }).then(() => {});
  const dlg = $('#dialog');
  dlg.querySelector('.help').replaceWith(h('table', {}, rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b)))));
}

// ---------------- 檔案 ----------------
function newProject() {
  if (doc.items.length && !confirm('確定要清空目前的作品嗎？（可按 Ctrl+Z 復原）')) return;
  doc.items = []; doc.selection = []; doc.commit();
  vp.setWorkplane(null);
}
function saveProject() {
  const name = $('#docname').value || '作品';
  download(new Blob([JSON.stringify({ ...doc.toJSON(), name })], { type: 'application/json' }), name + '.3dproj.json');
}
async function openProject() {
  const f = await pickFile('.json');
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    doc.load(j);
    if (j.name) $('#docname').value = j.name;
    vp.fit();
    ui.toast('已開啟 ' + f.name);
  } catch (e) { ui.toast('開啟失敗：' + e.message, true); }
}
async function importFile() {
  const f = await pickFile('.stl,.obj');
  if (!f) return;
  try {
    ui.toast('匯入中…');
    const r = await importMesh(f);
    doc.add({ kind: 'body', name: r.name, color: '#9e9e9e', hole: false, src: r.src, matrix: new THREE.Matrix4().toArray() });
    doc.commit();
    vp.fit(doc.selected());
  } catch (e) { ui.toast(e.message, true); }
}
function doExport(type, selectedOnly) {
  const items = selectedOnly ? doc.selected() : doc.items;
  const name = $('#docname').value || '作品';
  try {
    if (type === 'stl') exportSTL(items, name, true);
    else exportOBJ(items, name);
  } catch (e) { ui.toast(e.message, true); }
}

// ---------------- 範例 ----------------
function loadSample(which) {
  if (doc.items.length && !confirm('載入範例會取代目前的作品，確定嗎？')) return;
  doc.items = []; doc.selection = [];
  const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  if (which === 'keychain') {
    doc.add({ kind: 'body', name: '底板', color: '#4f8fd6', hole: false, src: { type: 'prim', kind: 'roundbox', params: { w: 60, d: 22, h: 3, r: 1 } }, matrix: T(0, 0, 0).toArray() }, { select: false });
    doc.add({ kind: 'body', name: '吊環孔', color: '#888', hole: true, src: { type: 'prim', kind: 'cylinder', params: { r: 2.5, h: 10 } }, matrix: T(-24, 0, -2).toArray() }, { select: false });
    const font = '"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif';
    doc.add({ kind: 'body', name: '文字', color: '#e0603c', hole: false, src: { type: 'text', params: { text: '我的名字', font, bold: true, size: 11, depth: 2 }, contours: textContours('我的名字', font, true, 11) }, matrix: T(5, 0, 3).toArray() }, { select: false });
    doc.commit(); vp.fit();
    ui.toast('範例：全選 (Ctrl+A) 後按「群組」即可挖出吊環孔；點文字可在右側改字');
    return;
  }
  if (which === 'vase') {
    const pts = [[0, 0], [18, 0], [22, 10], [24, 25], [18, 42], [12, 52], [14, 60], [0, 60]];
    const m = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    // 用多段線剖面（沿 Y 軸旋轉）
    doc.add({ kind: 'sketch', name: '花瓶剖面', shape: { type: 'polyline', pts }, contours: sketchContours({ type: 'polyline', pts }), matrix: m.toArray() });
    doc.commit(); vp.fit();
    ui.toast('範例：已選取「花瓶剖面」草圖，按「建構 → 旋轉成形」，旋轉軸選「草圖最左邊」');
  }
}

// ---------------- 屬性面板 ----------------
function numInput(value, onChange, step = 'any') {
  const i = h('input', { type: 'number', step, value: fmt(value, 3) });
  i.onchange = () => { const v = parseFloat(i.value); if (!isNaN(v)) onChange(v); };
  return i;
}
function xyzRow(label, vals, onChange) {
  const inputs = vals.map((v, k) => numInput(v, (nv) => { const a = vals.slice(); a[k] = nv; onChange(a, k); }));
  return h('div', { class: 'row' }, h('label', {}, label), h('div', { class: 'xyz' }, inputs));
}

let lastPropsSel = '';
function renderProps(live = false) {
  const el = $('#props');
  const sel = doc.selected();
  if (live && document.activeElement && el.contains(document.activeElement)) return;
  void lastPropsSel;
  el.innerHTML = '';
  if (!sel.length) {
    el.append(h('p', { class: 'muted' }, '尚未選取物件。'), h('div', { class: 'info' }, '提示：從上方「基本形體」放入方塊、圓柱…，或用「草圖」畫出形狀後「擠出」。'));
    return;
  }
  const box = vp.worldBox(sel);
  const size = box.getSize(new THREE.Vector3());
  const ctr = box.getCenter(new THREE.Vector3());
  if (sel.length > 1) {
    el.append(h('p', {}, `已選取 ${sel.length} 個物件`));
    el.append(h('div', { class: 'row' }, h('label', {}, '整體尺寸'), h('span', {}, `${fmt(size.x)} × ${fmt(size.y)} × ${fmt(size.z)} mm`)));
    for (const ax of ['x', 'y', 'z']) {
      el.append(h('div', { class: 'row' }, h('label', {}, `對齊 ${ax.toUpperCase()}`), h('div', { class: 'btnrow' },
        h('button', { class: 'btn', onclick: () => ops.align(ax, 'min') }, ax === 'z' ? '底' : '最小'),
        h('button', { class: 'btn', onclick: () => ops.align(ax, 'center') }, '置中'),
        h('button', { class: 'btn', onclick: () => ops.align(ax, 'max') }, ax === 'z' ? '頂' : '最大'))));
    }
    el.append(h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', onclick: () => ops.group() }, '群組'),
      h('button', { class: 'btn', onclick: () => ops.boolean('union') }, '聯集'),
      h('button', { class: 'btn', onclick: () => ops.boolean('subtract') }, '減去'),
      h('button', { class: 'btn', onclick: () => ops.boolean('intersect') }, '交集')));
    if (sel.every((s) => s.kind === 'sketch')) el.append(h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', onclick: extrudeDialog }, '擠出'), h('button', { class: 'btn', onclick: revolveDialog }, '旋轉成形')));
    return;
  }
  const it = sel[0];
  const nameIn = h('input', { type: 'text', value: it.name });
  nameIn.onchange = () => { doc.replace(it.id, { name: nameIn.value }); doc.commit(); };
  el.append(h('div', { class: 'row' }, h('label', {}, '名稱'), nameIn));

  if (it.kind === 'body') {
    const sw = h('div', { class: 'swatches' }, PALETTE.map((c) => h('button', { style: `background:${c}`, title: c, onclick: () => { doc.replace(it.id, { color: c, hole: false }); doc.commit(); } })));
    const ci = h('input', { type: 'color', value: it.color || '#4f8fd6' });
    ci.onchange = () => { doc.replace(it.id, { color: ci.value, hole: false }); doc.commit(); };
    sw.append(ci);
    el.append(h('div', { class: 'row' }, h('label', {}, '顏色'), sw));
    const hole = h('input', { type: 'checkbox', checked: !!it.hole });
    hole.onchange = () => { doc.replace(it.id, { hole: hole.checked }); doc.commit(); };
    el.append(h('div', { class: 'row' }, h('label', {}, '孔洞'), hole, h('span', { class: 'muted', style: 'font-size:12px' }, '群組時會被挖除')));
  }

  el.append(h('div', { class: 'sep' }));
  // 位置（以外框底部中心）
  el.append(xyzRow('位置', [ctr.x, ctr.y, box.min.z], (a) => {
    ops.transformWorld([it], new THREE.Matrix4().makeTranslation(a[0] - ctr.x, a[1] - ctr.y, a[2] - box.min.z));
    doc.commit();
  }));
  if (it.kind === 'body') {
    el.append(xyzRow('尺寸', [size.x, size.y, size.z], (a) => {
      if (a.some((v) => v <= 0)) return ui.toast('尺寸必須大於 0', true);
      ops.setSize(it, new THREE.Vector3(...a));
    }));
  }
  const mtx = new THREE.Matrix4().fromArray(it.matrix);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  mtx.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  const deg = [e.x, e.y, e.z].map((v) => THREE.MathUtils.radToDeg(v));
  el.append(xyzRow('旋轉 (°)', deg, (a) => {
    // 以外框中心為旋轉中心
    const nq = new THREE.Quaternion().setFromEuler(new THREE.Euler(...a.map((v) => THREE.MathUtils.degToRad(v)), 'XYZ'));
    const dq = nq.clone().multiply(q.clone().invert());
    const m = new THREE.Matrix4().makeTranslation(ctr.x, ctr.y, ctr.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(dq)).multiply(new THREE.Matrix4().makeTranslation(-ctr.x, -ctr.y, -ctr.z));
    ops.transformWorld([it], m);
    doc.commit();
  }));

  // 參數
  if (it.kind === 'body' && it.src.params && it.src.type !== 'revolve') {
    el.append(h('div', { class: 'sep' }));
    el.append(h('div', { class: 'muted', style: 'font-size:12px' }, it.src.type === 'prim' ? `${PRIMS[it.src.kind].name}參數（原始尺寸，不含縮放）` : '參數'));
    const P = it.src.params;
    if (it.src.type === 'text') {
      const t = h('textarea', { rows: 2 }); t.value = P.text;
      t.onchange = () => { if (t.value.trim()) ops.updateParams(it, { text: t.value }); };
      el.append(h('div', { class: 'row' }, h('label', {}, '文字'), t));
    }
    for (const [k, v] of Object.entries(P)) {
      if (typeof v !== 'number') continue;
      const lab = k === 'taper' ? '頂面縮放(倍)' : (PARAM_LABELS[k] || k);
      el.append(h('div', { class: 'row' }, h('label', {}, lab), numInput(v, (nv) => {
        if (k === 'n') nv = Math.max(3, Math.round(nv));
        else if (k !== 'twist' && k !== 'height' && k !== 'r2' && nv <= 0) return ui.toast('數值必須大於 0', true);
        try { ops.updateParams(it, { [k]: nv }); } catch (err) { ui.toast('參數無效：' + err.message, true); }
      })));
    }
  }
  if (it.kind === 'sketch') {
    el.append(h('div', { class: 'sep' }));
    const S = it.shape;
    const setShape = (patch) => {
      const shape = { ...S, ...patch };
      doc.replace(it.id, { shape, contours: sketchContours(shape) });
      doc.commit();
    };
    if (S.type === 'rect' || S.type === 'ellipse') {
      const w = Math.abs(S.x1 - S.x0), hh = Math.abs(S.y1 - S.y0);
      const cx = (S.x0 + S.x1) / 2, cy = (S.y0 + S.y1) / 2;
      el.append(xyzRow('寬/高', [w, hh, 0], (a) => setShape({ x0: cx - a[0] / 2, x1: cx + a[0] / 2, y0: cy - a[1] / 2, y1: cy + a[1] / 2 })));
    } else if (S.type === 'circle' || S.type === 'polygon') {
      el.append(h('div', { class: 'row' }, h('label', {}, '半徑'), numInput(S.r, (v) => v > 0 && setShape({ r: v }))));
      el.append(h('div', { class: 'row' }, h('label', {}, '直徑'), numInput(S.r * 2, (v) => v > 0 && setShape({ r: v / 2 }))));
      if (S.type === 'polygon') el.append(h('div', { class: 'row' }, h('label', {}, '邊數'), numInput(S.n, (v) => setShape({ n: Math.max(3, Math.round(v)) }), 1)));
    } else if (S.type === 'slot') {
      el.append(h('div', { class: 'row' }, h('label', {}, '槽寬'), numInput(S.w, (v) => v > 0 && setShape({ w: v }))));
    }
    el.append(h('div', { class: 'btnrow' },
      h('button', { class: 'btn primary', onclick: extrudeDialog }, '擠出'),
      h('button', { class: 'btn', onclick: revolveDialog }, '旋轉成形'),
      h('button', { class: 'btn', onclick: () => { vp.setWorkplane(new THREE.Matrix4().fromArray(it.matrix)); ui.toast('已將工作平面設到此草圖'); } }, '設為工作平面')));
  }

  if (it.kind === 'body') {
    try {
      const m = getManifold(it.src);
      const det = Math.abs(mtx.determinant());
      const vol = (m.volume() * det) / 1000;
      el.append(h('div', { class: 'info' },
        `體積：${fmt(vol, 2)} cm³　（PLA 約 ${fmt(vol * 1.24, 1)} g，實心）`, h('br'),
        `三角面數：${m.numTri().toLocaleString()}`, m.genus() > 0 ? `　孔洞數(虧格)：${m.genus()}` : ''));
    } catch (err) { /* ignore */ }
  }
}

// ---------------- 物件清單 ----------------
function renderOutliner() {
  const ul = $('#outliner');
  ul.innerHTML = '';
  $('#count').textContent = `(${doc.items.length})`;
  const sel = new Set(doc.selection);
  for (const it of [...doc.items].reverse()) {
    const li = h('li', { class: (sel.has(it.id) ? 'sel ' : '') + (it.visible === false ? 'hidden' : '') },
      it.kind === 'sketch' ? h('span', {}, '✏️') : h('span', { class: 'sw', style: it.hole ? 'background:repeating-linear-gradient(45deg,#bbb 0 3px,#fff 3px 6px)' : `background:${it.color}` }),
      h('span', { class: 'nm', title: '雙擊重新命名' }, it.group ? '▣ ' + it.name : it.name),
      h('button', { class: 'ib', title: it.locked ? '解除鎖定' : '鎖定（不能移動）', onclick: (ev) => { ev.stopPropagation(); doc.replace(it.id, { locked: !it.locked }); doc.commit(); } }, it.locked ? '🔒' : '🔓'),
      h('button', { class: 'ib', title: it.visible === false ? '顯示' : '隱藏', onclick: (ev) => { ev.stopPropagation(); doc.replace(it.id, { visible: it.visible === false }); doc.commit(); } }, it.visible === false ? '🙈' : '👁'));
    li.onclick = (ev) => {
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) doc.select(sel.has(it.id) ? doc.selection.filter((x) => x !== it.id) : [...doc.selection, it.id]);
      else doc.select(app.expandGroup([it.id]));
    };
    li.ondblclick = async () => {
      const r = await ui.form('重新命名', [{ key: 'n', label: '名稱', type: 'text', value: it.name }]);
      if (r && r.n.trim()) { doc.replace(it.id, { name: r.n.trim() }); doc.commit(); }
    };
    ul.append(li);
  }
}

// ---------------- 快捷鍵 ----------------
document.addEventListener('keydown', (ev) => {
  const tag = ev.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (tools.key(ev)) { ev.preventDefault(); return; }
  if (/^[0-9.\-]$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && vp.gizmo.typeOnHover(ev.key)) { ev.preventDefault(); return; }
  const k = ev.key.toLowerCase();
  const ctrl = ev.ctrlKey || ev.metaKey;
  const act = (fn) => { ev.preventDefault(); fn(); };
  if (ctrl) {
    if (k === 'z' && !ev.shiftKey) return act(() => doc.undo());
    if (k === 'y' || (k === 'z' && ev.shiftKey)) return act(() => doc.redo());
    if (k === 'd') return act(() => ops.duplicate([0, 0, 0]));
    if (k === 'c') return act(() => { clipboard = doc.selected().map((i) => ({ ...i, matrix: i.matrix.slice() })); ui.toast(`已複製 ${clipboard.length} 個物件`); });
    if (k === 'v') return act(() => {
      if (!clipboard.length) return;
      const ids = clipboard.map((it) => doc.add({ ...it, id: undefined, name: doc.autoName(it.name.replace(/ \d+$/, '')), matrix: new THREE.Matrix4().makeTranslation(10, 10, 0).multiply(new THREE.Matrix4().fromArray(it.matrix)).toArray() }, { select: false }).id);
      clipboard = clipboard.map((it) => ({ ...it, matrix: new THREE.Matrix4().makeTranslation(10, 10, 0).multiply(new THREE.Matrix4().fromArray(it.matrix)).toArray() }));
      doc.selection = ids; doc.commit();
    });
    if (k === 'a') return act(() => doc.select(doc.items.filter((i) => i.visible !== false).map((i) => i.id)));
    if (k === 'g') return act(() => (ev.shiftKey ? ops.ungroup() : ops.groupItems()));
    if (k === 'u') return act(() => ops.boolean('union'));
    if (k === 'i') return act(() => ops.boolean('intersect'));
    if (k === '-') return act(() => ops.boolean('subtract'));
    if (k === 's') return act(saveProject);
    if (k === 'o') return act(openProject);
    return;
  }
  if (k === 'delete' || k === 'backspace') return act(() => ops.remove());
  if (k === 'escape') return act(() => { ui._close?.(); tools.select(); doc.select([]); });
  if (k === 't' || k === 'r') return act(() => setGizmo('move'));
  if (k === 's') return act(() => setGizmo('scale'));
  if (k === 'd') return act(() => ops.drop());
  if (k === 'h') return act(() => ops.toggleHole());
  if (k === 'f') return act(() => vp.fit(doc.selected().length ? doc.selected() : null));
  if (k === 'm') return act(() => tools.set(new MeasureTool(tools)));
  if (k === 'p') return act(() => tools.set(new PressPullTool(tools)));
  if (k === 'x') return act(extrudeDialog);
  // 方向鍵微調
  const arrows = { arrowleft: [-1, 0, 0], arrowright: [1, 0, 0], arrowup: [0, 1, 0], arrowdown: [0, -1, 0], pageup: [0, 0, 1], pagedown: [0, 0, -1] };
  if (arrows[k] && doc.selection.length) return act(() => {
    const st = (vp.snap || 1) * (ev.shiftKey ? 10 : 1);
    const [x, y, z] = arrows[k];
    ops.transformWorld(doc.selected(), new THREE.Matrix4().makeTranslation(x * st, y * st, z * st));
    doc.commit();
  });
});

window.app = app;
