import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, useRef, type ReactNode } from "react";
import { haptic } from "../shell/native.ts";
import { animateSpring, edgeResistance } from "./gestures/spring.ts";
import { attachTouchGesture, vertical } from "./gestures/touch.ts";
import { Glyph, type GlyphName } from "./glyphs.tsx";

const noop = () => {};

/**
 * Modal sheet anchored to the bottom of a phone screen. Drag its handle, its
 * header, or its content while scrolled to the top to pull it down; past a
 * third of its height, or with a flick, it closes.
 */
export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  header,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Replaces the visible title row, such as a file icon and name. */
  header?: ReactNode;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="sheet-overlay" />
        <SheetContent
          title={title}
          description={description}
          header={header}
          onClose={() => onOpenChange(false)}
        >
          {children}
        </SheetContent>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function SheetContent({
  title,
  description,
  header,
  onClose,
  children,
}: {
  title: string;
  description: string | undefined;
  header: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const element = sheet.current;
    if (!element) return undefined;
    let cancel: () => void = noop;
    let height = 1;
    let offset = 0;
    const overlay = () =>
      element.ownerDocument.querySelector<HTMLElement>(".sheet-overlay");
    const paint = (value: number) => {
      offset = value;
      element.style.transform = value ? `translateY(${value}px)` : "";
      const scrim = overlay();
      if (scrim) scrim.style.opacity = String(1 - Math.min(1, value / height));
    };
    const detach = attachTouchGesture(element, {
      start: (_point, event) => {
        height = element.offsetHeight || 1;
        const content = body.current;
        const inBody =
          event.target instanceof Node && content?.contains(event.target);
        return !inBody || (content?.scrollTop ?? 0) <= 0;
      },
      decide: (dx, dy) =>
        vertical(dx, dy) ? (dy > 0 ? "claim" : "release") : "wait",
      move: (_dx, dy) => {
        cancel();
        paint(dy >= 0 ? dy : -edgeResistance(-dy, 24));
      },
      end: (_dx, dy, velocity) => {
        const dismiss = dy > height / 3 || velocity.y > 900;
        cancel = animateSpring({
          from: offset,
          to: dismiss ? height : 0,
          velocity: velocity.y / 1000, // px/s to px/ms
          onUpdate: paint,
          onRest: () => {
            if (!dismiss) return;
            haptic("light");
            close.current();
          },
        });
      },
      cancel: () => paint(0),
    });
    return () => {
      detach();
      cancel();
    };
  }, []);
  return (
    <DialogPrimitive.Content
      ref={sheet}
      className="sheet"
      {...(description ? {} : { "aria-describedby": undefined })}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        sheet.current?.focus();
      }}
    >
      <div className="sheet-handle" aria-hidden="true" />
      <div className="sheet-header">
        {header}
        <DialogPrimitive.Title
          className={header ? "visually-hidden" : "sheet-title"}
        >
          {title}
        </DialogPrimitive.Title>
      </div>
      {description ? (
        <DialogPrimitive.Description className="visually-hidden">
          {description}
        </DialogPrimitive.Description>
      ) : null}
      <div ref={body} className="sheet-body">
        {children}
      </div>
    </DialogPrimitive.Content>
  );
}

export type SheetAction = {
  id: string;
  label: string;
  icon: GlyphName;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
};

/** Actions of a sheet as large, single-tap rows. */
export function SheetActions({
  actions,
  onDone,
}: {
  actions: readonly SheetAction[];
  onDone: () => void;
}) {
  return (
    <div role="menu">
      {actions.map((action) => (
        <React.Fragment key={action.id}>
          {action.separatorBefore && (
            <hr className="sheet-separator" />
          )}
          <button
            type="button"
            role="menuitem"
            className={`sheet-item${action.danger ? " is-danger" : ""}`}
            disabled={action.disabled}
            onClick={() => {
              onDone();
              action.onSelect();
            }}
          >
            <Glyph name={action.icon} size={22} />
            {action.label}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
}
