/**
 * One gesture owns the finger at a time. A long press that starts dragging
 * an event claims it, so the period pager and the edge swipes let go.
 */
let owner: string | null = null;

export function claimGesture(name: string) {
  owner = name;
}

export function releaseGesture(name: string) {
  if (owner === name) owner = null;
}

/** Another gesture than `name` holds the finger. */
export function gestureTaken(name: string) {
  return owner !== null && owner !== name;
}
