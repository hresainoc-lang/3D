// 鍵盤數值輸入框：放置形體、畫草圖、把手操作時直接打數字
export class NumHud {
  constructor(container) {
    this.container = container;
    this.el = document.createElement('div');
    this.el.className = 'numhud';
    this.el.hidden = true;
    container.appendChild(this.el);
    this.fields = [];
    this.handlers = {};
  }
  get isOpen() { return !this.el.hidden; }
  // fields: [{ key, label, value, unit }]
  open(fields, handlers = {}, { title = '', fixed = null } = {}) {
    this.handlers = handlers;
    this.fixed = fixed;
    this.el.innerHTML = '';
    this.el.classList.toggle('fixed', !!fixed);
    if (title) {
      const t = document.createElement('div');
      t.className = 'nh-title';
      t.textContent = title;
      this.el.appendChild(t);
    }
    this.fields = fields.map((f) => {
      const row = document.createElement('label');
      row.className = 'nh-row';
      row.innerHTML = `<span class="nh-l"></span><input type="text" inputmode="decimal" autocomplete="off"><span class="nh-u"></span>`;
      row.querySelector('.nh-l').textContent = f.label;
      row.querySelector('.nh-u').textContent = f.unit || '';
      const input = row.querySelector('input');
      const fo = { ...f, input, dirty: false };
      input.value = fmt(f.value);
      input.addEventListener('input', () => { fo.dirty = input.value.trim() !== ''; this.handlers.input?.(this.values()); });
      input.addEventListener('focus', () => { this.lastFocus = fo; input.select(); });
      input.addEventListener('keydown', (e) => this.onKey(e, fo));
      this.el.appendChild(row);
      return fo;
    });
    const tip = document.createElement('div');
    tip.className = 'nh-tip';
    tip.textContent = handlers.tip || 'Tab 切換・Enter 確定・Esc 取消';
    this.el.appendChild(tip);
    this.el.hidden = false;
    if (fixed) { this.el.style.left = fixed.x + 'px'; this.el.style.top = fixed.y + 'px'; }
    this.lastFocus = null;
  }
  close() { this.el.hidden = true; this.fields = []; this.handlers = {}; }
  at(clientX, clientY) {
    if (this.fixed || this.el.hidden) return;
    const r = this.container.getBoundingClientRect();
    let x = clientX - r.left + 22, y = clientY - r.top + 18;
    x = Math.min(x, r.width - this.el.offsetWidth - 8);
    y = Math.min(y, r.height - this.el.offsetHeight - 8);
    this.el.style.left = x + 'px'; this.el.style.top = y + 'px';
  }
  // 依游標更新顯示值（使用者打過的欄位不覆蓋）
  live(values) {
    for (const f of this.fields) if (!f.dirty && values[f.key] !== undefined && document.activeElement !== f.input) f.input.value = fmt(values[f.key]);
  }
  values() {
    const o = {};
    for (const f of this.fields) {
      const v = parseFloat(f.input.value);
      o[f.key] = f.dirty && !isNaN(v) ? v : null;
      o['_' + f.key] = isNaN(v) ? null : v;
    }
    return o;
  }
  anyDirty() { return this.fields.some((f) => f.dirty); }
  reset() { for (const f of this.fields) f.dirty = false; }
  // 在畫面上直接打字時：把字元送進輸入框
  typeChar(ch) {
    if (!this.isOpen || !this.fields.length) return false;
    const f = this.lastFocus && this.fields.includes(this.lastFocus) ? this.lastFocus : this.fields[0];
    f.input.focus();
    f.input.value = ch;
    f.dirty = true;
    this.handlers.input?.(this.values());
    return true;
  }
  focusFirst() { this.fields[0]?.input.focus(); }
  onKey(e, fo) {
    e.stopPropagation();
    if (e.key === 'Tab') {
      e.preventDefault();
      const i = this.fields.indexOf(fo);
      const n = this.fields[(i + (e.shiftKey ? -1 : 1) + this.fields.length) % this.fields.length];
      n.input.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.handlers.enter?.(this.values());
    } else if (e.key === 'Escape') {
      e.preventDefault();
      fo.input.blur();
      this.handlers.cancel?.();
    }
  }
}

function fmt(v) {
  if (v === null || v === undefined || v === '' || isNaN(v)) return '';
  return String(+(+v).toFixed(2));
}

export const isNumKey = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9.\-]$/.test(e.key);
