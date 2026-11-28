import * as React from "react";
import { setTheme, useTheme } from "../../shell/theme.ts";
import { useToast } from "../../ui/toast.tsx";
import { setPref, useDevicePrefs, type DevicePrefs } from "./model.ts";
import { Choice, Group, Toggle } from "./parts.tsx";

export function DisplaySection() {
  const prefs = useDevicePrefs();
  const theme = useTheme();
  const { notify } = useToast();
  function save<K extends keyof DevicePrefs>(key: K, value: DevicePrefs[K]) {
    notify({
      message: setPref(key, value)
        ? "Enregistré sur cet appareil."
        : "Impossible d'enregistrer : le stockage du navigateur est bloqué.",
    });
  }
  return (
    <>
      <p className="mset-muted">
        Ces réglages s'appliquent à cet appareil uniquement.
      </p>
      <Group title="Thème">
        <Choice
          legend="Apparence"
          value={theme}
          options={[
            { value: "system", label: "Comme l'appareil" },
            { value: "light", label: "Clair" },
            { value: "dark", label: "Sombre" },
          ]}
          onChange={(value) => {
            setTheme(value);
            notify({ message: "Thème mis à jour." });
          }}
        />
      </Group>
      <Group title="Densité">
        <Choice
          legend="Espacement de la liste"
          value={prefs.density}
          options={[
            {
              value: "comfortable",
              label: "Confortable",
              hint: "Plus d'espace, cibles plus grandes",
            },
            {
              value: "compact",
              label: "Compacte",
              hint: "Plus de messages à l'écran",
            },
          ]}
          onChange={(value) => save("density", value)}
        />
        <Toggle
          label="Afficher l'aperçu du message"
          hint="Une ligne du contenu sous l'objet"
          checked={prefs.showSnippets}
          onChange={(value) => save("showSnippets", value)}
        />
      </Group>
      <Group
        title="Lecture"
        description="Sur téléphone, les messages s'ouvrent toujours en plein écran."
      >
        <Choice
          legend="Volet de lecture"
          value={prefs.readingPane}
          options={[
            { value: "right", label: "À droite de la liste" },
            { value: "below", label: "Sous la liste" },
            { value: "off", label: "Aucun", hint: "Ouvrir en plein écran" },
          ]}
          onChange={(value) => save("readingPane", value)}
        />
        <Toggle
          label="Regrouper en conversations"
          hint="Les réponses s'affichent avec le message d'origine"
          checked={prefs.conversationView}
          onChange={(value) => save("conversationView", value)}
        />
        <Choice
          legend="Marquer comme lu"
          value={prefs.markRead}
          options={[
            { value: "immediately", label: "À l'ouverture" },
            { value: "after2s", label: "Après 2 secondes" },
            { value: "never", label: "Manuellement" },
          ]}
          onChange={(value) => save("markRead", value)}
        />
        <Choice
          legend="Images distantes"
          value={prefs.showImages}
          options={[
            {
              value: "ask",
              label: "Demander avant d'afficher",
              hint: "Protège contre le pistage",
            },
            { value: "always", label: "Toujours afficher" },
          ]}
          onChange={(value) => save("showImages", value)}
        />
      </Group>
    </>
  );
}
