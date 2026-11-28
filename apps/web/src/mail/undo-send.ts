/**
 * Sending with a short delay during which it can be recalled ("Annuler").
 * The draft is saved before the delay starts, so leaving the page before the
 * message goes keeps it in Drafts; the browser asks before leaving. Timers
 * live outside React so they survive moving to another page of the app.
 */
type Pending = { timer: number; send: () => Promise<void> };
const pending = new Map<string, Pending>();

function warn(event: BeforeUnloadEvent) {
  if (pending.size === 0) return;
  event.preventDefault();
}
function watchUnload() {
  if (pending.size === 1) window.addEventListener("beforeunload", warn);
  if (pending.size === 0) window.removeEventListener("beforeunload", warn);
}

export type QueuedSend = {
  /** Stops the send; false when it already started. */
  cancel: () => boolean;
  /** Sends now instead of waiting for the delay. */
  flush: () => void;
};

/** Runs `send` after `delay` milliseconds unless cancelled first. */
export function queueSend(
  id: string,
  delay: number,
  send: () => Promise<void>,
): QueuedSend {
  const run = () => {
    const entry = pending.get(id);
    if (!entry) return;
    window.clearTimeout(entry.timer);
    pending.delete(id);
    watchUnload();
    void entry.send();
  };
  pending.set(id, { timer: window.setTimeout(run, delay), send });
  watchUnload();
  return {
    cancel() {
      const entry = pending.get(id);
      if (!entry) return false;
      window.clearTimeout(entry.timer);
      pending.delete(id);
      watchUnload();
      return true;
    },
    flush: run,
  };
}
