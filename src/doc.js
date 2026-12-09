// 文件模型：實體 (body) 與草圖 (sketch)，含復原/重做與存檔
let nextId = 1;
export const uid = () => 'e' + (nextId++).toString(36) + Math.random().toString(36).slice(2, 6);

export const PALETTE = ['#4f8fd6', '#e0603c', '#f2b632', '#53b36a', '#9b6ad6', '#e86fa6', '#3fbfbf', '#8c8c8c', '#d94848', '#6b8e23'];
let colorIdx = 0;
export const nextColor = () => PALETTE[colorIdx++ % PALETTE.length];

const clone = (it) => ({ ...it, matrix: it.matrix.slice() });

export class Doc {
  constructor() {
    this.items = [];
    this.selection = [];
    this.history = [];
    this.hIndex = -1;
    this.listeners = new Set();
    this.counters = {};
    this.commit();
  }
  on(fn) { this.listeners.add(fn); }
  emit(reason) { for (const fn of this.listeners) fn(reason); }

  get(id) { return this.items.find((i) => i.id === id); }
  selected() { return this.selection.map((id) => this.get(id)).filter(Boolean); }

  autoName(base) {
    this.counters[base] = (this.counters[base] || 0) + 1;
    return `${base} ${this.counters[base]}`;
  }

  add(item, { select = true } = {}) {
    item.id = item.id || uid();
    if (item.visible === undefined) item.visible = true;
    this.items.push(item);
    if (select) this.selection = [item.id];
    return item;
  }
  remove(ids) {
    const s = new Set(ids);
    this.items = this.items.filter((i) => !s.has(i.id));
    this.selection = this.selection.filter((id) => !s.has(id));
  }
  replace(id, patch) {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx < 0) return;
    this.items[idx] = { ...this.items[idx], ...patch };
  }
  select(ids) { this.selection = ids.filter((id) => this.get(id)); this.emit('selection'); }

  // ---- 復原 ----
  snapshot() { return { items: this.items.map(clone), selection: this.selection.slice() }; }
  commit() {
    this.history = this.history.slice(0, this.hIndex + 1);
    this.history.push(this.snapshot());
    if (this.history.length > 80) this.history.shift();
    this.hIndex = this.history.length - 1;
    this.emit('change');
    this.save();
  }
  restore(s) {
    this.items = s.items.map(clone);
    this.selection = s.selection.slice();
    this.emit('change');
    this.save();
  }
  undo() { if (this.hIndex > 0) this.restore(this.history[--this.hIndex]); }
  redo() { if (this.hIndex < this.history.length - 1) this.restore(this.history[++this.hIndex]); }

  // ---- 存檔 ----
  toJSON() {
    return {
      app: 'edu-3d-modeler', version: 1,
      items: this.items.map((it) => ({ ...it, src: it.src ? encodeSrc(it.src) : undefined })),
    };
  }
  load(json) {
    if (!json || !Array.isArray(json.items)) throw new Error('檔案格式不正確');
    this.items = json.items.map((it) => ({ ...it, src: it.src ? decodeSrc(it.src) : undefined }));
    this.selection = [];
    this.commit();
  }
  save() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      try { localStorage.setItem('edu3d-autosave', JSON.stringify(this.toJSON())); } catch (e) { /* 空間不足 */ }
    }, 400);
  }
}

function b64(arr) {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(str, Type) {
  const s = atob(str);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Type(bytes.buffer);
}
function encodeSrc(src) {
  if (src.type !== 'mesh') return src;
  return { type: 'mesh', verts: b64(src.verts), tris: b64(src.tris) };
}
function decodeSrc(src) {
  if (src.type !== 'mesh' || typeof src.verts !== 'string') return src;
  return { type: 'mesh', verts: unb64(src.verts, Float32Array), tris: unb64(src.tris, Uint32Array) };
}
