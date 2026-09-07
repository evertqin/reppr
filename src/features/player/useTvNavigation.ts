import { useEffect, useRef, type KeyboardEvent } from 'react';

const controlsSelector = 'button:not(:disabled):not([data-tv-pointer]), a[href], summary';
const isConfirm = (key: string) => key === 'Enter' || key === 'Select' || key === ' ';

/** Keep remote navigation inside the current screen and restore focus on step changes. */
export function useTvNavigation(enabled: boolean, focusKey: string) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    const primary = ref.current?.querySelector<HTMLElement>('[data-tv-primary]:not(:disabled)');
    (primary ?? ref.current?.querySelector<HTMLElement>(controlsSelector))?.focus();
  }, [enabled, focusKey]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!enabled || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey)
      return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('input, select, textarea, [contenteditable="true"]')
    )
      return;
    const controls = Array.from(ref.current?.querySelectorAll<HTMLElement>(controlsSelector) ?? []);
    const activeIndex = controls.findIndex((control) => control === document.activeElement);
    if (isConfirm(event.key)) {
      // Prevent native activation as well, so one press produces exactly one click.
      event.preventDefault();
      const active = document.activeElement;
      if (!event.repeat && active instanceof HTMLElement && ref.current?.contains(active))
        active.click();
      return;
    }
    const direction = ['ArrowDown', 'ArrowRight'].includes(event.key)
      ? 1
      : ['ArrowUp', 'ArrowLeft'].includes(event.key)
        ? -1
        : 0;
    if (direction) {
      event.preventDefault();
      const next =
        activeIndex < 0 ? 0 : Math.max(0, Math.min(controls.length - 1, activeIndex + direction));
      controls[next]?.focus();
    }
  };

  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (enabled && isConfirm(event.key)) event.preventDefault();
  };

  return { ref, onKeyDown, onKeyUp };
}
