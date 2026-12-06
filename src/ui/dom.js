import { ICONS, createElement } from './icons.js';

export function icon(name) {
  const node = ICONS[name] || ICONS.circle;
  if (!ICONS[name]) console.warn('icon missing', name);
  const el = createElement(node);
  el.setAttribute('aria-hidden', 'true');
  return el;
}

export function h(tag, props = {}, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'tip') el.dataset.tip = v;
    else if (k === 'key') el.dataset.key = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) { if (c === null || c === undefined || c === false) continue; el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
  return el;
}

export function ib(name, tip, onclick, extra = {}) {
  return h('button.ib', { tip, onclick, ...extra }, icon(name));
}

// ----- tooltips -----
let tipEl = null; let tipTimer = 0;
export function initTooltips() {
  tipEl = h('div.tip'); document.body.append(tipEl);
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest?.('[data-tip]');
    clearTimeout(tipTimer); tipEl.classList.remove('show');
    if (!t || e.pointerType === 'pen' && e.buttons) return;
    tipTimer = setTimeout(() => {
      const [txt, key] = t.dataset.tip.split('|');
      tipEl.innerHTML = ''; tipEl.append(txt); if (key || t.dataset.key) tipEl.append(h('kbd', {}, key || t.dataset.key));
      const r = t.getBoundingClientRect();
      tipEl.style.left = '0px'; tipEl.style.top = '0px'; tipEl.classList.add('show');
      const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
      let x, y;
      if (r.left < 60) { x = r.right + 8; y = r.top + r.height / 2 - th / 2; }
      else if (r.top < 60) { x = r.left + r.width / 2 - tw / 2; y = r.bottom + 8; }
      else { x = r.left + r.width / 2 - tw / 2; y = r.top - th - 8; }
      tipEl.style.left = Math.max(6, Math.min(innerWidth - tw - 6, x)) + 'px'; tipEl.style.top = Math.max(6, y) + 'px';
    }, 380);
  });
  document.addEventListener('pointerdown', () => { clearTimeout(tipTimer); tipEl.classList.remove('show'); });
}

// ----- slider (drag to scrub, double click to type) -----
export function slider({ label, icon: ic, min = 0, max = 1, step = 0.01, value = 0, unit = '', fmt, onInput, onCommit, curve = 1 }) {
  const fill = h('div.fill'); const val = h('div.val');
  const el = h('div.sl', {}, fill, h('div.lb', {}, ic ? icon(ic) : null, label), val);
  let v = value;
  const show = (x) => (fmt ? fmt(x) : (step >= 1 ? Math.round(x) : (+x).toFixed(step < 0.01 ? 3 : 2)) + unit);
  const toT = (x) => Math.pow((x - min) / (max - min), 1 / curve);
  const fromT = (t) => min + Math.pow(Math.max(0, Math.min(1, t)), curve) * (max - min);
  const render = () => { fill.style.width = (Math.max(0, Math.min(1, toT(v))) * 100) + '%'; val.textContent = show(v); };
  const snap = (x) => Math.max(min, Math.min(max, Math.round(x / step) * step));
  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    drag = { r, start: v };
    v = snap(fromT((e.clientX - r.left) / r.width)); render(); onInput?.(v);
  });
  el.addEventListener('pointermove', (e) => { if (!drag) return; const t = (e.clientX - drag.r.left) / drag.r.width; v = snap(fromT(t)); render(); onInput?.(v); });
  const up = () => { if (!drag) return; const s = drag.start; drag = null; onCommit?.(v, s); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('dblclick', () => {
    const inp = h('input', { value: String(+(+v).toFixed(4)) });
    el.append(inp); inp.focus(); inp.select();
    const done = (ok) => { if (ok) { const n = parseFloat(inp.value.replace(',', '.')); if (!isNaN(n)) { const s = v; v = Math.max(min, Math.min(max, n)); render(); onInput?.(v); onCommit?.(v, s); } } inp.remove(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
  });
  el.set = (x) => { v = x; render(); };
  el.get = () => v;
  render();
  return el;
}

export function select(options, value, onChange) {
  const s = h('select.sel', { onchange: () => onChange(isNaN(+s.value) ? s.value : +s.value) }, options.map(([l, v]) => h('option', { value: v, selected: v === value }, l)));
  const w = h('div.selw', {}, s); w.set = (v) => { s.value = v; }; return w;
}

export function seg(options, value, onChange) {
  const el = h('div.seg');
  const btns = options.map(([label, v, ic, tip]) => {
    const b = h('button', { tip, onclick: () => { set(v); onChange(v); } }, ic ? icon(ic) : null, label || null);
    b.dataset.v = v; el.append(b); return b;
  });
  const set = (v) => btns.forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
  set(value); el.set = set; return el;
}

export function toggle(label, value, onChange, ic) {
  const el = h('div.toggle', {}, h('div.sw'), ic ? icon(ic) : null, h('span', {}, label));
  let v = value; const r = () => el.classList.toggle('on', !!v); r();
  el.addEventListener('click', () => { v = !v; r(); onChange(v); });
  el.set = (x) => { v = x; r(); }; return el;
}

// ----- popovers / menus / modal / toast -----
let openPop = null;
export function closePop() { if (openPop) { openPop.remove(); openPop = null; } }
export function popover(anchor, content, cls = 'pop') {
  closePop();
  const p = h('div.' + cls, {}, content);
  document.body.append(p);
  // anchor can be an element or a point ({ clientX, clientY } from a mouse event): the menu opens at the cursor
  const pt = anchor && anchor.clientX != null && !(anchor instanceof Element);
  const r = pt ? { left: anchor.clientX, right: anchor.clientX, top: anchor.clientY, bottom: anchor.clientY - 6 } : anchor.getBoundingClientRect();
  const pw = p.offsetWidth, ph = p.offsetHeight;
  let x = r.left, y = r.bottom + 6;
  if (pt) { if (x + pw > innerWidth - 8) x = Math.max(8, r.left - pw); if (y + ph > innerHeight - 8) y = Math.max(8, r.top - ph); }
  if (r.left < 120 && cls === 'pop') { x = r.right + 8; y = r.top; }
  if (x + pw > innerWidth - 8) x = r.right - pw;
  if (x < 8) x = 8;
  if (y + ph > innerHeight - 8) y = Math.max(8, r.top - ph - 6);
  p.style.left = x + 'px'; p.style.top = y + 'px';
  openPop = p;
  setTimeout(() => {
    const off = (e) => { if (!p.contains(e.target) && !(anchor instanceof Element && anchor.contains(e.target))) { closePop(); document.removeEventListener('pointerdown', off, true); } };
    document.addEventListener('pointerdown', off, true);
  });
  return p;
}
export function menu(anchor, items) {
  const content = items.map((it) => (it === '-' ? h('hr') : h('button', { onclick: () => { closePop(); it.run(); } }, icon(it.icon), it.label, it.key ? h('kbd', {}, it.key) : null)));
  return popover(anchor, content, 'menu');
}

export function modal({ title, icon: ic, body, actions = [] }) {
  const bg = h('div.modal-bg');
  const close = () => bg.remove();
  const m = h('div.modal', {},
    h('header', {}, h('div.gi', {}, icon(ic || 'info')), h('h3', {}, title), ib('x', 'Fechar', close)),
    h('div.body', {}, body),
    actions.length ? h('footer', {}, actions.map((a) => h('button.btn' + (a.primary ? '.primary' : '.ghost'), { onclick: async () => { const keep = await a.run?.(); if (keep !== true) close(); } }, a.icon ? icon(a.icon) : null, a.label))) : null);
  bg.append(m); bg.addEventListener('pointerdown', (e) => { if (e.target === bg) close(); });
  document.body.append(bg);
  return { close, el: m };
}

let toastBox = null;
export function toast(msg, kind = 'info', ms = 3200) {
  if (!toastBox) { toastBox = h('div.toasts'); document.body.append(toastBox); }
  const t = h('div.toast' + (kind === 'err' ? '.err' : ''), {}, icon(kind === 'err' ? 'triangle-alert' : kind === 'ok' ? 'circle-check' : 'info'), h('span', {}, msg));
  toastBox.append(t); setTimeout(() => t.remove(), ms);
}

export function pickFile(accept, multiple = false) {
  return new Promise((res) => {
    const i = h('input', { type: 'file', accept, style: { display: 'none' } });
    if (multiple) i.multiple = true;
    i.addEventListener('change', () => { res(multiple ? [...i.files] : i.files[0] || null); i.remove(); });
    document.body.append(i); i.click();
  });
}

export function download(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const hex2rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
export const rgb2hex = (r, g, b) => '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');

// Collapsible + reorderable panel sections. Every `.sec` with a `.sec-h` header becomes a block (with the header-less
// `.sec`s that follow it). Click the header (or −/+) to fold it, drag the grip to reorder. Saved per panel in localStorage.
export function arrangeSections(root, key, defaultFirst = []) {
  const LS = 'pr-sec-' + key;
  let st; try { st = JSON.parse(localStorage.getItem(LS)) || {}; } catch { st = {}; }
  st.order = st.order || defaultFirst.slice(); st.col = st.col || [];
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch { /* ignore */ } };
  const kids = [...root.children]; const blocks = []; let cur = null;
  for (const el of kids) {
    const hd = el.classList.contains('sec') ? el.querySelector(':scope > .sec-h') : null;
    if (hd) { cur = { id: hd.textContent.trim(), head: el, hd, tails: [] }; blocks.push(cur); }
    else if (cur && el.classList.contains('sec')) cur.tails.push(el);
  }
  if (!blocks.length) return;
  const anchor = blocks[0].head;
  const marker = document.createComment('secs'); root.insertBefore(marker, anchor);
  const rank = (b) => { const i = st.order.indexOf(b.id); return i < 0 ? 1000 + blocks.indexOf(b) : i; };
  const place = () => {
    const sorted = [...blocks].sort((a, b) => rank(a) - rank(b));
    let ref = marker;
    for (const b of sorted) for (const el of [b.head, ...b.tails]) { ref.after(el); ref = el; }
  };
  const setCol = (b, on) => {
    b.head.classList.toggle('collapsed', on); b.tails.forEach((t) => { t.style.display = on ? 'none' : ''; });
    b.btn.innerHTML = ''; b.btn.append(icon(on ? 'plus' : 'minus')); b.btn.setAttribute('tip', on ? 'Mostrar' : 'Minimizar');
  };
  for (const b of blocks) {
    b.hd.classList.add('sec-hx');
    const grip = h('span.sec-grip', { tip: 'Arraste para mudar a ordem' }, icon('grip-vertical'));
    b.btn = h('button.sec-tg', { onclick: (e) => { e.stopPropagation(); toggle(b); } });
    b.hd.prepend(grip); b.hd.append(b.btn);
    const toggle = (bb) => { const on = !bb.head.classList.contains('collapsed'); setCol(bb, on); st.col = st.col.filter((x) => x !== bb.id); if (on) st.col.push(bb.id); save(); };
    b.hd.addEventListener('click', (e) => { if (e.target.closest('button:not(.sec-tg), input, select, .seg')) return; toggle(b); });
    // pointer-based drag (works with mouse, pen and touch)
    grip.addEventListener('click', (e) => e.stopPropagation());
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
      b.head.classList.add('dragging'); let tgt = null, after = false;
      const clear = () => blocks.forEach((x) => x.head.classList.remove('drop-before', 'drop-after'));
      const mv = (ev) => {
        clear(); tgt = null;
        for (const x of blocks) {
          if (x === b) continue; const r = x.head.getBoundingClientRect();
          const bottom = x.tails.length && x.tails[x.tails.length - 1].style.display !== 'none' ? x.tails[x.tails.length - 1].getBoundingClientRect().bottom : r.bottom;
          if (ev.clientY >= r.top && ev.clientY < bottom) { tgt = x; after = ev.clientY > (r.top + bottom) / 2; x.head.classList.add(after ? 'drop-after' : 'drop-before'); break; }
        }
      };
      const up = () => {
        grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        b.head.classList.remove('dragging'); clear();
        if (!tgt) return;
        const ids = [...blocks].sort((x, y) => rank(x) - rank(y)).map((x) => x.id).filter((x) => x !== b.id);
        ids.splice(ids.indexOf(tgt.id) + (after ? 1 : 0), 0, b.id);
        st.order = [...ids, ...st.order.filter((x) => !ids.includes(x))]; save(); place();
      };
      grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    setCol(b, st.col.includes(b.id));
  }
  place();
}
