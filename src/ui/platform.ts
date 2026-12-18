/**
 * Modern Web Platform progressive enhancement & fallback utilities:
 * - Conditional polyfills for <input type="checkbox" switch> and Popover API
 * - <dialog closedby="any"> light-dismiss fallback
 * - Top-layer exit animation fallback (overlay + discrete display probe)
 * - Toolbar focusgroup roving-tabindex fallback
 * - Native range slider CSS custom property synchronization
 */

let polyfillsBootstrapped = false;

export function bootstrapModernWebFallbacks(): void {
  if (polyfillsBootstrapped || typeof window === 'undefined') return;
  polyfillsBootstrapped = true;

  if (!('switch' in HTMLInputElement.prototype)) {
    void import('input-switch-polyfill/input-switch-polyfill.css');
    void import('input-switch-polyfill');
  }
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    void import('@oddbird/popover-polyfill');
  }
}

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

export function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

export async function closeDialogWithTransition(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 450)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

/**
 * Installs <dialog closedby="any"> light-dismiss fallback when unsupported
 * and wires animated close on cancel requests.
 */
export function attachDialogPlatformBehavior(
  dialog: HTMLDialogElement,
  onAfterClose?: () => void
): () => void {
  const handleCancel = (event: Event) => {
    event.preventDefault();
    void closeDialogWithTransition(dialog);
  };

  const handleClose = () => {
    dialog.returnValue = '';
    onAfterClose?.();
  };

  dialog.addEventListener('cancel', handleCancel);
  dialog.addEventListener('close', handleClose);

  let cleanupBackdrop: (() => void) | null = null;
  if (!('closedBy' in HTMLDialogElement.prototype) && dialog.getAttribute('closedby') === 'any') {
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        void closeDialogWithTransition(dialog);
      }
      pressedOutside = false;
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    cleanupBackdrop = () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }

  return () => {
    dialog.removeEventListener('cancel', handleCancel);
    dialog.removeEventListener('close', handleClose);
    cleanupBackdrop?.();
  };
}

/**
 * Installs roving-tabindex keyboard navigation on a role="toolbar" container
 * strictly when native `focusgroup` is unavailable.
 */
export function attachToolbarRovingFallback(toolbar: HTMLElement): () => void {
  if ('focusGroup' in HTMLElement.prototype) {
    return () => {};
  }

  const getItems = () =>
    Array.from(
      toolbar.querySelectorAll<HTMLElement>(
        'button:not([hidden]), input:not([hidden]), [role="button"]:not([hidden])'
      )
    );

  const initTabStops = () => {
    const items = getItems();
    if (items.length === 0) return;
    const hasActive = items.some((el) => el.tabIndex === 0);
    if (!hasActive) {
      items.forEach((el, idx) => {
        el.tabIndex = idx === 0 ? 0 : -1;
      });
    }
  };
  initTabStops();

  const onFocusIn = (e: FocusEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const items = getItems();
    if (!items.includes(target)) return;
    items.forEach((el) => {
      el.tabIndex = el === target ? 0 : -1;
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const items = getItems();
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (currentIndex === -1) return;

    const vertical = toolbar.getAttribute('aria-orientation') === 'vertical';
    const rtl = getComputedStyle(toolbar).direction === 'rtl';
    let nextIndex: number | null = null;

    if (vertical) {
      if (e.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length;
      else if (e.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length;
    } else {
      const step = rtl ? -1 : 1;
      if (e.key === 'ArrowRight') nextIndex = (currentIndex + step + items.length) % items.length;
      else if (e.key === 'ArrowLeft')
        nextIndex = (currentIndex - step + items.length) % items.length;
    }

    if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = items.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      items.forEach((el, idx) => {
        el.tabIndex = idx === nextIndex ? 0 : -1;
      });
      items[nextIndex].focus();
    }
  };

  toolbar.addEventListener('focusin', onFocusIn);
  toolbar.addEventListener('keydown', onKeyDown);

  return () => {
    toolbar.removeEventListener('focusin', onFocusIn);
    toolbar.removeEventListener('keydown', onKeyDown);
  };
}
