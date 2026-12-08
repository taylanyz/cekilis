// Basit toast bildirimleri. #toasts kapsayıcısı aria-live="polite".
import { el } from './dom.js';

const ICONS = { info: 'ℹ️', success: '✅', warn: '⚠️', error: '⛔' };

export function toast(message, { type = 'info', timeout = 3000, action = null } = {}) {
  let root = document.getElementById('toasts');
  if (!root) {
    root = el('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite' });
    document.body.append(root);
  }

  const t = el(
    'div',
    { class: `toast toast-${type}` },
    el('span', { class: 'toast-icon', 'aria-hidden': 'true', text: ICONS[type] || ICONS.info }),
    el('span', { class: 'toast-msg', text: message }),
  );

  let timer = 0;
  const dismiss = () => {
    clearTimeout(timer);
    t.classList.remove('show');
    setTimeout(() => t.remove(), 320);
  };

  if (action) {
    t.append(
      el('button', {
        class: 'toast-action',
        type: 'button',
        onclick: () => {
          dismiss();
          action.onClick();
        },
      }, action.label),
    );
  }
  t.append(el('button', { class: 'toast-close', type: 'button', 'aria-label': 'Bildirimi kapat', onclick: dismiss }, '✕'));

  root.append(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
  timer = setTimeout(dismiss, action ? Math.max(timeout, 6000) : timeout);

  while (root.children.length > 4) root.firstElementChild.remove();
}
