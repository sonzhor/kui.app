// Помощники DOM. Весь пользовательский текст попадает в страницу только через
// textContent/атрибуты (никакого innerHTML с данными) — защита от XSS.

/**
 * h('div', {class: 'x', onclick: fn, 'aria-label': '…'}, 'текст', child, [массив детей])
 * Значения null/undefined/false у атрибутов и детей пропускаются.
 */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k in el && typeof v !== 'string') el[k] = v; // value, checked, disabled, hidden…
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function fill(el, ...children) { clear(el); append(el, children); return el; }
export const $ = (sel, root = document) => root.querySelector(sel);

/** Экранирование для редких мест, где нужен HTML-текст (например, title). */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Сегментированный переключатель с aria-pressed. */
export function segmented(label, options, value, onChange) {
  const box = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  const render = (v) => [...box.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  options.forEach(([v, text]) => box.append(h('button', { type: 'button', 'data-v': String(v), onclick: () => { render(v); onChange(v); } }, text)));
  render(value);
  box.set = render;
  return box;
}

/** Кнопка с состоянием загрузки: busy(true) блокирует и показывает спиннер. */
export function busyButton(btn) {
  const label = btn.textContent;
  return (on, text) => {
    btn.disabled = !!on;
    btn.setAttribute('aria-busy', String(!!on));
    if (on) fill(btn, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text || label);
    else fill(btn, label);
  };
}

// ---------- Уведомления ----------
let toastBox = null;
/**
 * @param {string} message
 * @param {{type?:'info'|'error'|'success', timeout?:number, action?:{label:string, run:()=>void}}} [o]
 */
export function toast(message, { type = 'info', timeout = 5000, action = null } = {}) {
  if (!toastBox) {
    toastBox = document.getElementById('toasts') || document.body.appendChild(h('div', { id: 'toasts', class: 'toasts' }));
  }
  const close = () => { el.remove(); };
  const el = h('div', { class: 'toast ' + type, role: type === 'error' ? 'alert' : 'status' },
    h('span', null, message),
    action && h('button', { type: 'button', class: 'sm', onclick: () => { close(); action.run(); } }, action.label),
    h('button', { type: 'button', class: 'sm', 'aria-label': 'Хабарламаны жабу', onclick: close }, '×'));
  toastBox.append(el);
  while (toastBox.children.length > 4) toastBox.firstChild.remove();
  if (timeout) setTimeout(close, timeout);
  return el;
}

export const fmtMs = (s) => `${s > 0 ? '+' : s < 0 ? '−' : ''}${Math.round(Math.abs(s) * 1000)} мс`;
export const pct = (x) => `${Math.round(x * 100)} %`;
export function fmtDate(ts) {
  const d = new Date(ts);
  return d.toLocaleString('kk-KZ', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'glyph');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', 'assets/icons.svg#' + name);
  svg.append(use);
  return svg;
}
