import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { haptic } from "../shell/native.ts";
import { trackDrag, noop } from "../ui/gestures/drag.ts";
import { animateSpring, gentle, rubberBand } from "../ui/gestures/spring.ts";

/** Whether a released downward drag of `height` dismisses the sheet. */
export function sheetDismisses(
  delta: number,
  velocity: number,
  height: number,
) {
  return delta > height * 0.3 || (velocity > 0.5 && delta > 24);
}

/**
 * A modal sheet rising from the bottom of the screen, for short choices on
 * phones. Drag its handle or header down to dismiss it; the scrim, Escape
 * and Back close it too.
 */
export function BottomSheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement | null>(null);
  const close = useRef(onOpenChange);
  useEffect(() => {
    close.current = onOpenChange;
  });
  const handleRef = useCallback((handle: HTMLDivElement | null) => {
    if (!handle) return undefined;
    let offset = 0;
    let stop: () => void = noop;
    const paint = (value: number) => {
      offset = value;
      sheet.current?.style.setProperty(
        "transform",
        `translate3d(0, ${String(value)}px, 0)`,
      );
    };
    const settle = (to: number, velocity: number, done?: () => void) => {
      stop();
      stop = animateSpring({
        from: offset,
        to,
        velocity,
        config: gentle,
        onUpdate: paint,
        onRest: done,
      });
    };
    const stopDrag = trackDrag(handle, {
      axis: "y",
      mouse: true,
      onStart: () => stop(),
      onMove: ({ delta }) =>
        paint(delta > 0 ? delta : rubberBand(delta, 0) * 0.2),
      onEnd({ delta, velocity }) {
        const height = sheet.current?.offsetHeight ?? 400;
        if (sheetDismisses(delta, velocity, height)) {
          haptic("light");
          settle(height, velocity, () => close.current(false));
        } else
          settle(0, velocity, () =>
            sheet.current?.style.removeProperty("transform"),
          );
      },
      onCancel: () => settle(0, 0),
    });
    return () => {
      stop();
      stopDrag();
    };
  }, []);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="sheet-overlay" />
        <DialogPrimitive.Content
          ref={sheet}
          className="sheet"
          aria-describedby={undefined}
        >
          <div className="sheet-grab" ref={handleRef}>
            <span className="sheet-handle" aria-hidden="true" />
            <DialogPrimitive.Title className="sheet-title">
              {title}
            </DialogPrimitive.Title>
          </div>
          <div className="sheet-body">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** One full-width choice in a sheet. */
export function SheetItem({
  icon,
  children,
  onSelect,
  pressed,
  disabled,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <DialogPrimitive.Close asChild>
      <button
        type="button"
        className="sheet-item"
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onSelect}
      >
        {icon}
        <span>{children}</span>
      </button>
    </DialogPrimitive.Close>
  );
}
