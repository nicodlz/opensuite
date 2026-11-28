import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useRef, type ReactNode } from "react";
import { useMediaQuery } from "../shell/media.ts";
import { initialFocus } from "../ui/dialog.tsx";
import { Icon } from "../ui/icons.tsx";
import { useSheetDrag } from "./gestures/sheet-drag.ts";
import { phoneLayoutQuery } from "./views.ts";

/**
 * Calendar's modal window. A centered dialog on wide screens; on phones a
 * full-screen page (`full`), which a swipe from the left edge closes like
 * Back, or a bottom sheet that a finger drags down to dismiss.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  full = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** On phones, cover the screen (editors) instead of a bottom sheet. */
  full?: boolean;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {open && (
        <SheetContent
          title={title}
          description={description}
          full={full}
          onClose={() => onOpenChange(false)}
        >
          {children}
        </SheetContent>
      )}
    </DialogPrimitive.Root>
  );
}

function SheetContent({
  title,
  description,
  full,
  onClose,
  children,
}: {
  title: string;
  description: string;
  full: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const phone = useMediaQuery(phoneLayoutQuery);
  const ref = useRef<HTMLDivElement>(null);
  useSheetDrag(ref, phone && !full, onClose);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="cal-dialog-overlay" />
      <DialogPrimitive.Content
        ref={ref}
        className="cal-dialog"
        data-full={(phone && full) || undefined}
        data-sheet={(phone && !full) || undefined}
        data-swipe-back={(phone && full) || undefined}
        onOpenAutoFocus={(event) => {
          if (!(event.currentTarget instanceof HTMLElement)) return;
          event.preventDefault();
          (initialFocus(event.currentTarget) ?? event.currentTarget).focus();
        }}
      >
        {phone && !full && (
          <div className="cal-sheet-grip" data-sheet-grip aria-hidden="true" />
        )}
        <div className="cal-dialog-heading" data-sheet-grip>
          {phone && full && (
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="cal-icon-button"
                aria-label="Fermer"
              >
                <Icon name="back" />
              </button>
            </DialogPrimitive.Close>
          )}
          <div className="cal-dialog-titles">
            <DialogPrimitive.Title className="cal-dialog-title">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="cal-dialog-description">
              {description}
            </DialogPrimitive.Description>
          </div>
          {!(phone && full) && (
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="cal-icon-button"
                aria-label="Fermer"
              >
                <Icon name="close" />
              </button>
            </DialogPrimitive.Close>
          )}
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
