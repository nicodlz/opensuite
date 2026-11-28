import * as React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
import { Glyph } from "./glyphs.tsx";
import type { SheetAction } from "./sheet.tsx";

export type MenuAction = SheetAction & { shortcut?: string };

/** The items of a dropdown or context menu. */
export function MenuItems({ actions }: { actions: readonly MenuAction[] }) {
  return actions.map((action) => (
    <React.Fragment key={action.id}>
      {action.separatorBefore && <Menu.Separator className="menu-separator" />}
      <Menu.Item
        className={`menu-item${action.danger ? " is-danger" : ""}`}
        disabled={action.disabled === true}
        onSelect={action.onSelect}
      >
        <Glyph name={action.icon} />
        <span>{action.label}</span>
        {action.shortcut && <kbd>{action.shortcut}</kbd>}
      </Menu.Item>
    </React.Fragment>
  ));
}

/** A ⋮ button with its dropdown menu. */
export function MoreMenu({
  label,
  actions,
  className = "mono-icon-button",
  align = "end",
  trigger,
}: {
  label: string;
  actions: readonly MenuAction[];
  className?: string;
  align?: "start" | "end";
  trigger?: ReactNode;
}) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button type="button" className={className} aria-label={label} data-no-long-press>
          {trigger ?? <Glyph name="moreVert" />}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu-content" align={align} sideOffset={4} collisionPadding={8}>
          <MenuItems actions={actions} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** A menu opened at a point, such as a right click. */
export function PointMenu({
  at,
  actions,
  onClose,
}: {
  at: { x: number; y: number } | null;
  actions: readonly MenuAction[];
  onClose: () => void;
}) {
  return (
    <Menu.Root
      modal={false}
      open={at !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Menu.Trigger asChild>
        <span
          aria-hidden="true"
          style={{
            position: "fixed",
            left: at?.x ?? 0,
            top: at?.y ?? 0,
            width: 1,
            height: 1,
            pointerEvents: "none",
          }}
        />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="menu-content"
          align="start"
          side="bottom"
          collisionPadding={8}
        >
          <MenuItems actions={actions} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
