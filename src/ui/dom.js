/* Shared UI helpers: formatting, escaping, toast, modal, and Chinese localization helpers. */
import { fmtM } from '../engine/core.js';
import { ZH } from '../data/zh.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function pName(p) {
  const raw = typeof p === 'string' ? p : (p && p.name) || '';
  return ZH.name(raw) || raw;
}

export function tName(abbr) {
  return ZH.team(abbr) || abbr || '-';
}

export function tShort(abbr) {
  return ZH.teamShort(abbr) || abbr || '-';
}

export function ovrClass(ovr) {
  if (ovr >= 90) return 's';
  if (ovr >= 82) return 'a';
  return 'b';
}

export function ovrSpan(ovr) {
  const v = Math.round(ovr || 70);
  return `<span class="ovr ${ovrClass(v)}">${v}</span>`;
}

export function pct(v) {
  if (!Number.isFinite(v)) return '0.0%';
  return `${(v * 100).toFixed(1)}%`;
}

export function ppgOf(p) {
  return p && p.st && p.st.gp ? (p.st.pts / p.st.gp).toFixed(1) : '0.0';
}

export function rpgOf(p) {
  return p && p.st && p.st.gp ? (p.st.reb / p.st.gp).toFixed(1) : '0.0';
}

export function apgOf(p) {
  return p && p.st && p.st.gp ? (p.st.ast / p.st.gp).toFixed(1) : '0.0';
}

export function logoImg(abbr, size = 24) {
  return `<img src="assets/logos/${esc(abbr)}.png" alt="${esc(abbr)}" style="width:${size}px;height:${size}px;object-fit:contain" onerror="this.style.display='none'" />`;
}

export { fmtM };

let toastTimer = null;
export function toast(msg, ms = 3200) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = String(msg || '');
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

export function openModal(html, { lock = false, onClose = null } = {}) {
  const m = $('#modal');
  if (!m) return;
  m.dataset.lock = lock ? '1' : '0';
  m._onClose = onClose;
  m.innerHTML = `<div class="box">${lock ? '' : '<button class="x" data-close-modal="1" title="关闭">×</button>'}${html}</div>`;
  m.classList.remove('hidden');
}

export function closeModal(force = false) {
  const m = $('#modal');
  if (!m) return;
  if (!force && m.dataset.lock === '1') return;
  m.classList.add('hidden');
  m.innerHTML = '';
  const cb = m._onClose;
  m._onClose = null;
  if (typeof cb === 'function') cb();
}

export function bindModalShell() {
  const m = $('#modal');
  if (!m || m._bound) return;
  m._bound = true;
  m.addEventListener('click', (e) => {
    if (e.target === m || e.target.closest('[data-close-modal]')) {
      closeModal(false);
    }
  });
}
