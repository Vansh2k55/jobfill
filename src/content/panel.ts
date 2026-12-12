import type { FillSummary } from '../shared/types';

let host: HTMLElement | null = null;
let collapsed = false;

const CSS = `
:host { all: initial; }
.panel { position: fixed; right: 16px; top: 72px; width: 330px; max-height: 55vh; display: flex; flex-direction: column;
  background: #fff; color: #1f2937; border: 1px solid #d1d5db; border-radius: 10px; box-shadow: 0 8px 28px rgba(0,0,0,.18);
  font: 13px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; z-index: 2147483647; }
header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid #e5e7eb; }
header strong { flex: 1; font-size: 14px; }
.panel.min .stats, .panel.min .body, .panel.min .note { display: none; }
.panel.min { width: auto; }
.close, .min-btn { border: 0; background: none; font-size: 18px; cursor: pointer; color: #6b7280; line-height: 1; }
.stats { padding: 8px 12px; color: #4b5563; }
.stats b.ok { color: #047857; } .stats b.warn { color: #b45309; }
.body { overflow: auto; padding: 0 6px 8px; }
h4 { margin: 8px 6px 4px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #6b7280; }
button.item { display: block; width: 100%; text-align: left; border: 0; background: #fffbeb; border-left: 3px solid #f59e0b;
  margin: 4px 0; padding: 6px 8px; border-radius: 4px; cursor: pointer; font: inherit; color: inherit; }
button.item:hover { background: #fef3c7; }
.item .reason { display: block; color: #92400e; font-size: 12px; }
details { margin: 4px 6px; } summary { cursor: pointer; color: #374151; }
ul { margin: 4px 0; padding-left: 16px; } li { margin: 2px 0; color: #374151; } li span { color: #6b7280; }
.note { padding: 0 12px 10px; color: #6b7280; font-size: 12px; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: Array<Node | string>) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

export function showPanel(summary: FillSummary, onJump: (id: string) => void, auto: boolean): void {
  if (!host || !host.isConnected) {
    host = document.createElement('div');
    host.setAttribute('data-jobfill-ui', '');
    host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);
  }
  const root = host.shadowRoot!;
  root.replaceChildren();
  root.append(el('style', { textContent: CSS }));

  const close = el('button', { className: 'close', title: 'Close', textContent: '×' });
  close.onclick = () => host?.remove();
  const minimize = el('button', { className: 'min-btn', title: 'Collapse / expand', textContent: '–' });

  const stats = el('div', { className: 'stats' });
  stats.innerHTML = `<b class="ok">${summary.filled.length}</b> filled · <b class="warn">${summary.attention.length}</b> need attention · ${summary.kept} already had values`;

  const body = el('div', { className: 'body' });
  if (summary.attention.length) {
    body.append(el('h4', { textContent: 'Needs your attention' }));
    for (const a of summary.attention) {
      const b = el('button', { className: 'item', title: 'Jump to this field' }, a.label, el('span', { className: 'reason', textContent: a.reason ?? '' }));
      b.onclick = () => onJump(a.id);
      body.append(b);
    }
  }
  if (summary.filled.length) {
    const list = el('ul');
    for (const f of summary.filled) list.append(el('li', {}, `${f.label}: `, el('span', { textContent: f.value ?? '' })));
    body.append(el('details', {}, el('summary', { textContent: `Filled (${summary.filled.length})` }), list));
  }

  const panel = el(
      'div',
      { className: collapsed ? 'panel min' : 'panel' },
      el('header', {}, el('strong', { textContent: `JobFill · ${summary.adapter}${summary.attention.length ? ` · ${summary.attention.length} to review` : ''}` }), minimize, close),
      stats,
      body,
      el('div', {
        className: 'note',
        textContent: auto
          ? 'Auto-fill is on for this site. Review each step; Next and Submit stay with you.'
          : 'Review the page before continuing. Next and Submit stay with you.',
      }),
    );
  minimize.onclick = () => {
    collapsed = !collapsed;
    panel.classList.toggle('min', collapsed);
  };
  root.append(panel);
}
