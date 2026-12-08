// Native <dialog> tabanlı erişilebilir modal bileşeni (alert/confirm yerine).
import { el, prefersReducedMotion } from './dom.js';

let seq = 0;

/**
 * openModal({ title, body, actions, dismissValue, className, initialFocus, onOpen })
 * body: Node | (close) => Node
 * actions: [{ label, value, variant: 'primary'|'secondary'|'ghost'|'danger', autofocus, submit: formId }]
 * Promise döner; kapanınca seçilen value ile resolve olur (ESC / dışarı tık => dismissValue).
 */
export function openModal({
  title,
  body = null,
  actions = [{ label: 'Tamam', value: true, variant: 'primary' }],
  dismissValue = null,
  className = '',
  initialFocus = null,
  onOpen = null,
} = {}) {
  return new Promise((resolve) => {
    const id = `modal-title-${++seq}`;
    const prevFocus = document.activeElement;
    let done = false;

    const dlg = el('dialog', { class: `modal ${className}`.trim(), 'aria-labelledby': id });

    const close = (value) => {
      if (done) return;
      done = true;
      dlg.classList.add('closing');
      const finish = () => {
        if (dlg.open) dlg.close();
        dlg.remove();
        const active = document.activeElement;
        if (prevFocus && document.contains(prevFocus) && (!active || active === document.body)) {
          prevFocus.focus({ preventScroll: true });
        }
        resolve(value);
      };
      if (prefersReducedMotion()) finish();
      else setTimeout(finish, 170);
    };

    const content = typeof body === 'function' ? body(close) : body;

    const btns = actions.map((a) =>
      el(
        'button',
        {
          class: `btn btn-${a.variant || 'secondary'}`,
          type: a.submit ? 'submit' : 'button',
          form: a.submit || null,
          onclick: a.submit ? null : () => close(a.value),
        },
        a.label,
      ),
    );

    const card = el(
      'div',
      { class: 'modal-card' },
      el(
        'div',
        { class: 'modal-head' },
        el('h2', { id, class: 'modal-title', text: title }),
        el('button', { class: 'icon-btn modal-x', type: 'button', 'aria-label': 'Kapat', onclick: () => close(dismissValue) }, '✕'),
      ),
      content ? el('div', { class: 'modal-body' }, content) : null,
      btns.length ? el('div', { class: 'modal-actions' }, btns) : null,
    );
    dlg.append(card);

    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(dismissValue);
    });
    // Tarayıcı diyaloğu cancel olayı olmadan kapatırsa (ör. Chrome'da art arda ESC) promise asılı kalmasın
    dlg.addEventListener('close', () => {
      if (!done) close(dismissValue);
    });
    // Arka plana (backdrop) tıklayınca kapan
    dlg.addEventListener('mousedown', (e) => {
      if (e.target === dlg) close(dismissValue);
    });

    document.body.append(dlg);
    dlg.showModal();

    const auto = btns.find((_, i) => actions[i].autofocus);
    const target = initialFocus || auto || btns[btns.length - 1] || card.querySelector('button');
    target?.focus();
    onOpen?.(dlg, close);
  });
}

/** Evet/Hayır onayı. danger=true ise odak varsayılan olarak "Vazgeç"te durur. */
export function confirmDialog({
  title,
  message,
  confirmLabel = 'Evet',
  cancelLabel = 'Vazgeç',
  danger = false,
  icon = null,
}) {
  const body = el(
    'div',
    { class: 'confirm-body' },
    icon ? el('p', { class: 'confirm-icon', 'aria-hidden': 'true', text: icon }) : null,
    el('p', { text: message }),
  );
  return openModal({
    title,
    body,
    dismissValue: false,
    actions: [
      { label: cancelLabel, value: false, variant: 'ghost', autofocus: danger },
      { label: confirmLabel, value: true, variant: danger ? 'danger' : 'primary', autofocus: !danger },
    ],
  });
}
