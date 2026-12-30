import type { KeyboardEvent } from 'react';
// On TV use Up/Down to move through form fields; Left/Right change a selected number or option.
export function navigateEditor(event: KeyboardEvent<HTMLDivElement>) {
  const el = event.target;
  if (!(el instanceof HTMLElement) || event.altKey || event.ctrlKey || event.metaKey) return;
  const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (direction) {
    const fields = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled),input:not(:disabled),select:not(:disabled),summary',
      ),
    ).filter((e) => e.getClientRects().length > 0);
    const idx = fields.indexOf(el);
    if (idx < 0) return;
    event.preventDefault();
    event.stopPropagation();
    fields[Math.min(fields.length - 1, Math.max(0, idx + direction))]?.focus();
    return;
  }
  const change = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!change) return;
  if (el instanceof HTMLSelectElement) {
    event.preventDefault();
    event.stopPropagation();
    el.selectedIndex = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + change));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (el instanceof HTMLInputElement && el.type === 'number') {
    event.preventDefault();
    event.stopPropagation();
    const value = Number(el.value) + change * (Number(el.step) || 1);
    const bounded = Math.min(
      el.max ? Number(el.max) : Infinity,
      Math.max(el.min ? Number(el.min) : 0, value),
    );
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      el,
      String(bounded),
    );
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
