import * as React from "react";
import { useEffect, useState } from "react";
import {
  browserPermission,
  enablePush,
  isIosUninstalled,
  pushClient,
  pushIsOn,
  pushScope,
  supportsPush,
} from "../../push/client.ts";
import { useToast } from "../../ui/toast.tsx";
import { Group, Toggle, Unavailable } from "./parts.tsx";

type Status = "loading" | "unsupported" | "denied" | "off" | "on";
const statusText: Record<Status, string> = {
  loading: "Vérification…",
  unsupported: "Non pris en charge par ce navigateur",
  denied: "Bloquées dans les réglages du navigateur",
  off: "Désactivées",
  on: "Activées",
};

/** Mail push notifications for this device, through the real push API. */
export function NotificationsSection() {
  const { notify } = useToast();
  const [status, setStatus] = useState<Status>("loading");
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const supported = supportsPush();
  const iosUninstalled = isIosUninstalled();
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const next: Status = !supported
          ? "unsupported"
          : browserPermission() === "denied"
            ? "denied"
            : (await pushIsOn("mail"))
              ? "on"
              : "off";
        const privacy = await pushClient.push.privacy({});
        if (controller.signal.aborted) return;
        setStatus(next);
        setDetails(privacy.showDetails);
      } catch {
        if (controller.signal.aborted) return;
        setStatus(supported ? "off" : "unsupported");
        notify({ message: "Impossible de charger les notifications." });
      }
    })();
    return () => {
      controller.abort();
    };
  }, [supported, notify]);
  async function perform(action: () => Promise<string>) {
    setBusy(true);
    try {
      notify({ message: await action() });
    } catch {
      notify({ message: "La modification a échoué. Réessayez." });
    } finally {
      setBusy(false);
    }
  }
  async function toggle(on: boolean) {
    if (on) {
      const permission = await enablePush("mail");
      setStatus(
        permission === "granted"
          ? "on"
          : permission === "denied"
            ? "denied"
            : "off",
      );
      return permission === "granted"
        ? "Notifications activées sur cet appareil."
        : "Autorisation refusée.";
    }
    const reg = await navigator.serviceWorker.getRegistration(
      pushScope("mail"),
    );
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await pushClient.push.unsubscribe({
        product: "mail",
        endpoint: sub.endpoint,
      });
      await sub.unsubscribe();
    }
    setStatus("off");
    return "Notifications désactivées sur cet appareil.";
  }
  return (
    <>
      <Group title="Cet appareil">
        <Toggle
          label="Nouveaux messages"
          hint={statusText[status]}
          checked={status === "on"}
          disabled={
            busy ||
            iosUninstalled ||
            status === "loading" ||
            status === "unsupported" ||
            status === "denied"
          }
          onChange={(on) => void perform(() => toggle(on))}
        />
        <Toggle
          label="Afficher l'expéditeur et l'objet"
          hint={
            details
              ? "Visible sur l'écran verrouillé"
              : "Les notifications indiquent « Nouveau message »"
          }
          checked={details}
          disabled={busy || status === "loading"}
          onChange={(value) =>
            void perform(async () => {
              await pushClient.push.setPrivacy({ showDetails: value });
              setDetails(value);
              return "Préférence enregistrée.";
            })
          }
        />
      </Group>
      {(iosUninstalled || status === "unsupported") && (
        <Unavailable>
          Sur iPhone et iPad (iOS 16.4 ou ultérieur), ajoutez Esuno à l'écran
          d'accueil puis ouvrez-le depuis l'icône pour activer les
          notifications.
        </Unavailable>
      )}
      {status === "denied" && (
        <Unavailable>
          Les notifications sont bloquées. Autorisez-les dans les réglages du
          navigateur ou de l'appareil, puis revenez ici.
        </Unavailable>
      )}
      {status === "on" && (
        <div className="mset-actions">
          <button
            type="button"
            className="mset-button"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                await pushClient.push.test({ product: "mail" });
                return "Notification de test envoyée.";
              })
            }
          >
            Envoyer un test
          </button>
        </div>
      )}
    </>
  );
}
