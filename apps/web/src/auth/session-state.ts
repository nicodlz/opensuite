import { auth } from "./client.ts";
import { returnKey } from "./handoff.tsx";

export const sessionKey = ["auth", "session"];
export const sessionQuery = {
  queryKey: sessionKey,
  queryFn: () => auth.session(),
  retry: false,
};
export function expireSession() {
  if (window.location.pathname === "/settings/billing")
    sessionStorage.setItem(
      returnKey,
      `${window.location.pathname}${window.location.search}`,
    );
  sessionStorage.setItem("auth-session-expired", "1");
  window.dispatchEvent(new Event("opensuite-session-expired"));
}
