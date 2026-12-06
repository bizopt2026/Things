import { useRef, type PointerEvent, type MouseEvent } from 'react';

/** Props for a modal backdrop that closes only when the press both starts and ends on it — a tap that opened
 *  the dialog (whose follow-up mouse events land on the new backdrop) or a text drag that ends outside doesn't. */
export function useBackdropClose(onClose: () => void) {
  const down = useRef(false);
  return {
    onPointerDown: (e: PointerEvent) => { down.current = e.target === e.currentTarget; },
    onClick: (e: MouseEvent) => { const ok = down.current && e.target === e.currentTarget; down.current = false; if (ok) onClose(); },
  };
}
