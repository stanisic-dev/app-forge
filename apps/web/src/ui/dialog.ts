import { icons } from './icons.js';

/** In-page modal with focus trap, Esc and backdrop close. Never a native dialog. */
export function openModal(opts: {
  title: string;
  icon?: string;
  body: HTMLElement | string;
  actions: {
    label: string;
    kind?: 'primary' | 'danger' | 'ghost';
    onClick?: () => boolean | void;
    id?: string;
  }[];
}): () => void {
  const previous = document.activeElement as HTMLElement | null;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <header class="modal-head"><span class="chip-icon">${opts.icon ?? icons.layers}</span><h2 id="modal-title">${opts.title}</h2>
    <button class="icon-btn modal-x" type="button" aria-label="Close">${icons.cross}</button></header>
    <div class="modal-body"></div><footer class="modal-actions"></footer></div>`;
  const body = backdrop.querySelector('.modal-body') as HTMLElement;
  if (typeof opts.body === 'string') body.innerHTML = opts.body;
  else body.append(opts.body);
  const footer = backdrop.querySelector('.modal-actions') as HTMLElement;
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    previous?.focus();
  };
  for (const a of opts.actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${a.kind ?? 'ghost'}`;
    if (a.id) b.id = a.id;
    b.textContent = a.label;
    b.addEventListener('click', () => {
      if (a.onClick?.() === false) return;
      close();
    });
    footer.append(b);
  }
  const focusables = () =>
    [...backdrop.querySelectorAll<HTMLElement>('button, input, textarea, [tabindex="0"]')].filter(
      (el) => !el.hasAttribute('disabled'),
    );
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      const f = focusables();
      if (!f.length) return;
      const first = f[0] as HTMLElement;
      const last = f[f.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('.modal-x')?.addEventListener('click', close);
  document.body.append(backdrop);
  (
    body.querySelector<HTMLElement>('input, textarea') ??
    footer.querySelector<HTMLElement>('.primary, .danger, button')
  )?.focus();
  return close;
}

export function toast(text: string, kind: 'info' | 'ok' | 'warn' = 'info'): void {
  let host = document.querySelector('.toasts');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.append(host);
  }
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `<span class="chip-icon">${kind === 'ok' ? icons.check : kind === 'warn' ? icons.warn : icons.dot}</span><span></span>`;
  (t.lastElementChild as HTMLElement).textContent = text;
  host.append(t);
  setTimeout(() => t.classList.add('out'), 3200);
  setTimeout(() => t.remove(), 3700);
}
