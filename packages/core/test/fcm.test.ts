/* oxlint-disable typescript/require-await, typescript/unbound-method */
import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createFcmTransport,
  createRoutingTransport,
  isNativeEndpoint,
  nativeKind,
} from "../src/adapters/fcm.ts";
import {
  createNotificationDispatcher,
  type NotificationStore,
  type PushSubscriptionRecord,
  type PushTransport,
} from "../src/services/notifications.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const account = {
  project_id: "esuno-test",
  client_email: "sender@esuno-test.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  token_uri: "https://oauth2.example.test/token",
};
const token = `${"d".repeat(22)}:APA91b${"x".repeat(120)}`;
const device = (product = "mail"): PushSubscriptionRecord => ({
  id: `row-${product}`,
  endpoint: `fcm:${product}:${token}`,
  p256dh: "",
  auth: "",
  failureCount: 0,
});
const payload = JSON.stringify({
  title: "Maya Chen",
  body: "Le compte rendu est prêt.",
  url: "/mail?thread=t1&message=m1",
  tag: "mail:m1",
});

const bodyOf = (call?: { init: RequestInit }) =>
  typeof call?.init.body === "string" ? call.init.body : "";
const visible = {
  title: "Maya Chen",
  url: "/mail?thread=t1&message=m1",
  tag: "mail:m1",
};

function google(answer: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async (url, init) => {
      calls.push({ url, init });
      if (url === account.token_uri)
        return Response.json({ access_token: "ya29.test", expires_in: 3600 });
      return answer(url, init);
    },
  );
  return { fetcher, calls };
}

/** A transport whose sends FCM refuses with this status and error code. */
const refusing = (status: number, errorCode: string) =>
  createFcmTransport(
    account,
    google(() =>
      Response.json(
        { error: { status: "X", details: [{ errorCode }] } },
        { status },
      ),
    ).fetcher,
  );

describe("FCM HTTP v1 transport", () => {
  it("signs a service account grant and sends a data-only message", async () => {
    const { fetcher, calls } = google(() => Response.json({ name: "m/1" }));
    await createFcmTransport(account, fetcher).send(device(), payload, {
      ttl: 60,
    });
    const grant = new URLSearchParams(bodyOf(calls[0]));
    expect(grant.get("grant_type")).toBe(
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
    );
    const [header = "", claims = "", signature = ""] = (
      grant.get("assertion") ?? ""
    ).split(".");
    expect(
      verify(
        "RSA-SHA256",
        Buffer.from(`${header}.${claims}`),
        publicKey,
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
    expect(
      JSON.parse(Buffer.from(claims, "base64url").toString()),
    ).toMatchObject({
      iss: account.client_email,
      aud: account.token_uri,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
    });
    expect(calls[1]?.url).toBe(
      "https://fcm.googleapis.com/v1/projects/esuno-test/messages:send",
    );
    expect(new Headers(calls[1]?.init.headers).get("authorization")).toBe(
      "Bearer ya29.test",
    );
    expect(JSON.parse(bodyOf(calls[1]))).toEqual({
      message: {
        token,
        data: {
          v: "1",
          product: "mail",
          kind: "message",
          title: "Maya Chen",
          body: "Le compte rendu est prêt.",
          url: "/mail?thread=t1&message=m1",
          tag: "mail:m1",
        },
        android: { priority: "HIGH", ttl: "60s", collapse_key: "mail:m1" },
      },
    });
  });

  it("reuses the access token until it nearly expires", async () => {
    let clock = 1_000_000;
    const { fetcher } = google(() => Response.json({}));
    const transport = createFcmTransport(account, fetcher, () => clock);
    await transport.send(device(), payload);
    await transport.send(device("calendar"), payload);
    expect(
      fetcher.mock.calls.filter(([url]) => url === account.token_uri),
    ).toHaveLength(1);
    clock += 3_590_000;
    await transport.send(device(), payload);
    expect(
      fetcher.mock.calls.filter(([url]) => url === account.token_uri),
    ).toHaveLength(2);
  });

  it("drops uninstalled apps but never devices when the sender itself is refused", async () => {
    const store: NotificationStore = {
      claim: async () => true,
      release: async () => {},
      showDetails: async () => true,
      eligible: async () => [device()],
      success: vi.fn<NotificationStore["success"]>(async () => {}),
      purge: vi.fn<NotificationStore["purge"]>(async () => {}),
      failure: vi.fn<NotificationStore["failure"]>(async () => {}),
    };
    const notify = (transport: PushTransport) =>
      createNotificationDispatcher(store, transport).notifyWithResult(
        "u",
        "mail",
        visible,
      );
    await notify(refusing(404, "UNREGISTERED"));
    expect(store.purge).toHaveBeenCalledTimes(1);
    await notify(refusing(403, "SENDER_ID_MISMATCH"));
    await notify(refusing(401, "THIRD_PARTY_AUTH_ERROR"));
    await notify(refusing(503, "UNAVAILABLE"));
    expect(store.purge).toHaveBeenCalledTimes(1);
    expect(store.failure).toHaveBeenCalledTimes(3);
  });

  it("names the Android notification kind", () => {
    expect(nativeKind("mail", "mail:1")).toBe("message");
    expect(nativeKind("calendar", "reminder:1")).toBe("reminder");
    expect(nativeKind("calendar", "invitation:1")).toBe("invitation");
    expect(nativeKind("drive", "share:1")).toBe("share");
  });
});

describe("routing transport", () => {
  it("sends FCM devices natively and other endpoints with Web Push", async () => {
    const web = { send: vi.fn<PushTransport["send"]>(async () => {}) };
    const native = { send: vi.fn<PushTransport["send"]>(async () => {}) };
    const transport = createRoutingTransport(web, native);
    await transport.send(device(), payload);
    await transport.send(
      { ...device(), endpoint: "https://fcm.googleapis.com/fcm/send/abc" },
      payload,
    );
    expect(native.send).toHaveBeenCalledTimes(1);
    expect(web.send).toHaveBeenCalledTimes(1);
    expect(isNativeEndpoint("fcm:mail:abc")).toBe(true);
    expect(isNativeEndpoint("fcm:other:abc")).toBe(false);
    expect(isNativeEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(
      false,
    );
  });

  it("backs off instead of dropping a device when its transport is not configured", async () => {
    await expect(
      createRoutingTransport(undefined, undefined).send(device(), payload),
    ).rejects.toMatchObject({ statusCode: 503 });
  });
});
