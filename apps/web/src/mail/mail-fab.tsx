import * as React from "react";
import { useEffect, useState, type RefObject } from "react";
import { Icon } from "../ui/icons.tsx";

/**
 * "Nouveau message" floating at the bottom right on narrow screens. It
 * folds to its icon while the list scrolls down and opens again on the way
 * back up, like a phone mail app.
 */
export function MailFab({
  scroller,
  onCompose,
}: {
  scroller: RefObject<HTMLElement | null>;
  onCompose: () => void;
}) {
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    let last = element.scrollTop;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = element.scrollTop;
      if (Math.abs(top - last) < 8) return;
      setFolded(top > last && top > 24);
      last = top;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", onScroll);
    };
  }, [scroller]);
  return (
    <button
      type="button"
      className={`mail-fab ${folded ? "folded" : ""}`}
      aria-label="Nouveau message"
      onClick={onCompose}
    >
      <Icon name="edit" size={22} />
      <span aria-hidden="true">Nouveau message</span>
    </button>
  );
}
