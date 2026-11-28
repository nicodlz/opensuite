import * as React from "react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMediaQuery } from "../shell/media.ts";
import { useSheetDrag } from "./gestures/sheet-drag.ts";
import { clamp } from "./pointer.ts";
import { phoneLayoutQuery } from "./views.ts";

/** Where a floating card fits beside `rect`, else below or above it. */
function placeBeside(rect: DOMRect, width: number, height: number) {
  const gap = 8;
  const maxLeft = window.innerWidth - width - gap;
  const maxTop = window.innerHeight - height - gap;
  let left = rect.right + gap;
  let top = rect.top;
  if (left > maxLeft) left = rect.left - width - gap;
  if (left < gap) {
    left = clamp(rect.left + rect.width / 2 - width / 2, gap, maxLeft);
    top =
      rect.bottom + gap > maxTop ? rect.top - height - gap : rect.bottom + gap;
  }
  return { left, top: clamp(top, gap, Math.max(gap, maxTop)) };
}

function useDismiss(
  ref: React.RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  useEffect(() => {
    function down(event: PointerEvent) {
      if (event.target instanceof Node && ref.current?.contains(event.target))
        return;
      // Toasts (Undo) stay usable while a popover is open.
      if (event.target instanceof Element && event.target.closest(".toast"))
        return;
      onClose();
    }
    function key(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    }
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [ref, onClose]);
}

/**
 * Non-modal card anchored beside a rectangle. On phones it is a bottom
 * sheet over a dimmed page: it slides up, and a finger dragging its grip
 * down dismisses it. Focus moves in and returns to the opener on close.
 */
export function Popover({
  rect,
  labelledBy,
  onClose,
  className = "",
  children,
}: {
  rect: DOMRect;
  labelledBy: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const sheet = useMediaQuery(phoneLayoutQuery);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setPosition(
      sheet
        ? { left: 0, top: 0 }
        : placeBeside(rect, element.offsetWidth, element.offsetHeight),
    );
  }, [rect, sheet]);
  const [opener] = useState(() => document.activeElement);
  const placed = position !== null;
  useEffect(() => {
    if (!placed) return;
    const element = ref.current;
    const marked = element?.querySelector<HTMLElement>("[data-autofocus]");
    // A phone sheet takes focus itself unless it opens for typing, so no
    // focus ring lands on its first button after a tap.
    const target =
      sheet && !(marked instanceof HTMLInputElement) ? element : marked;
    (target ?? element)?.focus({ preventScroll: true });
    // Focus moves once, when the popover is placed.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    },
    [opener],
  );
  useDismiss(ref, onClose);
  useSheetDrag(ref, sheet, onClose);
  return (
    <>
      {sheet && <div className="cal-sheet-scrim" aria-hidden="true" />}
      <dialog
        ref={ref}
        open
        aria-labelledby={labelledBy}
        tabIndex={-1}
        data-sheet={sheet || undefined}
        className={`cal-popover ${className}`}
        style={
          sheet
            ? undefined
            : (position ?? { left: 0, top: 0, visibility: "hidden" })
        }
      >
        {sheet && (
          <div className="cal-sheet-grip" data-sheet-grip aria-hidden="true" />
        )}
        {children}
      </dialog>
    </>
  );
}
