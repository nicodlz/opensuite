import { createSign } from "node:crypto";
import { z } from "zod";
import type {
  PushSubscriptionRecord,
  PushTransport,
} from "../services/notifications.ts";

/** Fields of a Google service account key used to send with FCM HTTP v1. */
export interface FcmServiceAccount {
  readonly project_id: string;
  readonly client_email: string;
  readonly private_key: string;
  readonly token_uri: string;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Error shape the dispatcher reads: 404/410 purge the device, others back off. */
class FcmError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const NATIVE = /^fcm:(mail|calendar|drive):([A-Za-z0-9:_-]+)$/;
export const isNativeEndpoint = (endpoint: string) => NATIVE.test(endpoint);

const grantSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
});
const visibleSchema = z.object({
  title: z.string(),
  body: z.string().optional(),
  url: z.string(),
  tag: z.string(),
});
const errorSchema = z.object({
  error: z
    .object({
      status: z.string().optional(),
      details: z
        .array(z.object({ errorCode: z.string().optional() }).loose())
        .optional(),
    })
    .loose()
    .optional(),
});

const base64url = (value: string) => Buffer.from(value).toString("base64url");

/** Notification kind for the Android channel: message, reminder, invitation or share. */
export function nativeKind(product: string, tag: string) {
  if (product === "mail") return "message";
  if (product === "drive") return "share";
  return /invit/i.test(tag) ? "invitation" : "reminder";
}

/**
 * FCM HTTP v1 sender for the Esuno Android apps. Messages are data-only so
 * the app builds the notification itself (channels per app, grouping, mail
 * actions, deep link to `url`). The payload is the dispatcher's, already
 * reduced when the user hides message details.
 */
export function createFcmTransport(
  account: FcmServiceAccount,
  fetcher: Fetch = fetch,
  now: () => number = Date.now,
): PushTransport {
  let cached: { token: string; until: number } | undefined;
  const accessToken = async () => {
    const current = now();
    if (cached !== undefined && cached.until > current + 60_000)
      return cached.token;
    const issued = Math.floor(current / 1000);
    const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(
      JSON.stringify({
        iss: account.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: account.token_uri,
        iat: issued,
        exp: issued + 3600,
      }),
    )}`;
    const signature = createSign("RSA-SHA256")
      .update(unsigned)
      .sign(account.private_key, "base64url");
    const response = await fetcher(account.token_uri, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const grant = grantSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (!response.ok || !grant.success)
      // Our credentials, not the device: retry later, never purge.
      throw new FcmError(503, "FCM authorization failed");
    const lifetime = grant.data.expires_in ?? 3600;
    cached = {
      token: grant.data.access_token,
      until: current + lifetime * 1000,
    };
    return cached.token;
  };
  return {
    async send(subscription: PushSubscriptionRecord, payload, options) {
      const match = NATIVE.exec(subscription.endpoint);
      if (match === null) throw new FcmError(410, "Not an FCM device");
      const [, product = "", token = ""] = match;
      const visible = visibleSchema.parse(JSON.parse(payload));
      const data: Record<string, string> = {
        v: "1",
        product,
        kind: nativeKind(product, visible.tag),
        title: visible.title,
        url: visible.url,
        tag: visible.tag,
        ...(visible.body === undefined ? {} : { body: visible.body }),
      };
      const response = await fetcher(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${await accessToken()}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token,
              data,
              android: {
                priority:
                  options?.urgency === "low" || options?.urgency === "very-low"
                    ? "NORMAL"
                    : "HIGH",
                ttl: `${String(options?.ttl ?? 300)}s`,
                collapse_key: visible.tag.slice(0, 100),
              },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (response.ok) return;
      const parsed = errorSchema.safeParse(
        await response.json().catch(() => null),
      );
      const error = parsed.success ? parsed.data.error : undefined;
      const code =
        error?.details?.find((detail) => detail.errorCode)?.errorCode ??
        error?.status ??
        "";
      if (response.status === 401) cached = undefined;
      // UNREGISTERED: app removed or token rotated; INVALID_ARGUMENT: bad token.
      if (
        code === "UNREGISTERED" ||
        (response.status === 400 && code === "INVALID_ARGUMENT") ||
        response.status === 404
      )
        throw new FcmError(410, `FCM device gone (${code})`);
      if (response.status === 401 || response.status === 403)
        throw new FcmError(503, "FCM sender not authorized");
      throw new FcmError(
        response.status >= 400 && response.status <= 599
          ? response.status
          : 503,
        `FCM delivery failed (${code || response.status})`,
      );
    },
  };
}

/** Web Push endpoints and FCM devices through the same dispatcher. */
export function createRoutingTransport(
  web: PushTransport | undefined,
  native: PushTransport | undefined,
): PushTransport {
  return {
    async send(subscription, payload, options) {
      const target = isNativeEndpoint(subscription.endpoint) ? native : web;
      // Not configured on this server (yet): back off, keep the device.
      if (target === undefined)
        throw new FcmError(503, "Push transport not configured");
      await target.send(subscription, payload, options);
    },
  };
}
