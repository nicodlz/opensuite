import { contract, type PushProduct } from "@opensuite/contracts";
import { createORPCClient } from "@orpc/client";
import type { ContractRouterClient } from "@orpc/contract";
import { OpenAPILink } from "@orpc/openapi-client/fetch";
import { activeLayout } from "../origins.ts";
import {
  nativePushAvailable,
  nativePushStatus,
  requestNativePushPermission,
} from "../shell/esuno-app.ts";
import {
  notificationEnabledEvent,
  notificationEnabledStorageKey,
} from "./hook.ts";

export const pushClient: ContractRouterClient<typeof contract> =
  createORPCClient(
    new OpenAPILink(contract, { url: `${window.location.origin}/api` }),
  );
/** Remove server records for this session across origins and this origin's browser endpoints before signing out. */
export async function clearPushOnSignOut(
  binding?: string,
  onUnauthorized?: () => void,
) {
  const client =
    binding && !import.meta.env.DEV
      ? createORPCClient<ContractRouterClient<typeof contract>>(
          new OpenAPILink(contract, {
            url: `${window.location.origin}/api/bound`,
            headers: { "x-opensuite-session-binding": binding },
            fetch: async (request, init) => {
              const response = await fetch(request, init);
              if (response.status === 401) onUnauthorized?.();
              return response;
            },
          }),
        )
      : pushClient;
  if (!import.meta.env.DEV) await client.push.clearSession({});
  // The Android shell owns its push token and clears it in its own sign-out.
  if (nativePushAvailable()) return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    registrations.map(async (registration) => {
      const script =
        registration.active?.scriptURL ??
        registration.waiting?.scriptURL ??
        registration.installing?.scriptURL;
      if (!script) return;
      const url = new URL(script);
      if (
        url.origin !== window.location.origin ||
        !/^\/push-sw-v\d+\.js$/.test(url.pathname)
      )
        return;
      const name = url.searchParams.get("product");
      if (name !== "mail" && name !== "calendar" && name !== "drive") return;
      const product: PushProduct = name;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        if (!import.meta.env.DEV)
          await client.push.unsubscribe({
            product,
            endpoint: subscription.endpoint,
          });
        if (!(await subscription.unsubscribe()))
          throw new Error("Could not disable notifications on this device.");
      }
    }),
  );
}

/** Feature entry points share the same browser subscription and API flow. */
export function supportsPush() {
  if (nativePushAvailable()) return true;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}
export function isIosUninstalled() {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && !("standalone" in navigator && navigator.standalone === true);
}
export function pushScope(product: PushProduct) {
  return activeLayout().split ? "/" : `/${product}/`;
}
const calendarZone = (product: PushProduct) =>
  product === "calendar"
    ? { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
    : {};
/** Refresh the zone for an existing subscription without creating a new one. */
export async function refreshCalendarTimeZone() {
  if (nativePushAvailable() || !supportsPush()) return;
  const registration = await navigator.serviceWorker.getRegistration(
    pushScope("calendar"),
  );
  const sub = await registration?.pushManager.getSubscription();
  if (sub)
    await pushClient.push.status({
      product: "calendar",
      endpoint: sub.endpoint,
      ...calendarZone("calendar"),
    });
}
export async function pushIsOn(product: PushProduct) {
  // In the Android shell, notifications come through the app (FCM), not Web Push.
  const native = await nativePushStatus();
  if (native !== null) return native === "granted";
  const reg =
    (await navigator.serviceWorker.getRegistration(pushScope(product))) ??
    (await navigator.serviceWorker.register(
      `/push-sw-v1.js?product=${product}`,
      { scope: pushScope(product), updateViaCache: "none" },
    ));
  const sub = await reg.pushManager.getSubscription();
  return (
    !!sub &&
    (
      await pushClient.push.status({
        product,
        endpoint: sub.endpoint,
        ...calendarZone(product),
      })
    ).subscribed
  );
}
function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const bytes = atob(
    key.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (key.length % 4)) % 4),
  );
  return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}
/** Call only from an explicit user action. */
export async function enablePush(
  product: PushProduct,
): Promise<NotificationPermission> {
  const native = await requestNativePushPermission();
  if (native !== null) {
    if (native === "granted") announceEnabled(product);
    return native;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission;
  const { publicKey } = await pushClient.push.publicKey({});
  const reg = await navigator.serviceWorker.register(
    `/push-sw-v1.js?product=${product}`,
    { scope: pushScope(product), updateViaCache: "none" },
  );
  let sub = await reg.pushManager.getSubscription();
  if (
    sub &&
    !(
      await pushClient.push.status({
        product,
        endpoint: sub.endpoint,
        ...calendarZone(product),
      })
    ).subscribed
  ) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub)
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
  const json = sub.toJSON();
  if (!json.keys?.["p256dh"] || !json.keys["auth"])
    throw new Error("Missing subscription keys");
  await pushClient.push.subscribe({
    product,
    endpoint: sub.endpoint,
    p256dh: json.keys["p256dh"],
    auth: json.keys["auth"],
    userAgent: navigator.userAgent.slice(0, 200),
    ...calendarZone(product),
  });
  announceEnabled(product);
  return permission;
}

/** Closes suggestions in this tab and other same-origin tabs once enabled. */
function announceEnabled(product: PushProduct) {
  window.dispatchEvent(
    new CustomEvent(notificationEnabledEvent, { detail: product }),
  );
  try {
    localStorage.setItem(
      notificationEnabledStorageKey,
      `${product}:${Date.now()}:${Math.random()}`,
    );
  } catch {
    /* The subscription works even when storage is unavailable. */
  }
}

/**
 * The browser's notification permission; "default" where the Notification API
 * is missing, as in the Android shell's WebView.
 */
export function browserPermission(): NotificationPermission {
  return "Notification" in window ? Notification.permission : "default";
}
