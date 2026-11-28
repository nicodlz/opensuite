import * as React from "react";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Button } from "../ui/button.tsx";
import { TextField } from "../ui/text-field.tsx";
import { useToast } from "../ui/toast.tsx";

export function errorMessage(error: unknown) {
  if (
    error instanceof Error &&
    ["NotAllowedError", "AbortError", "TimeoutError"].includes(error.name)
  )
    return "Demande de clé de sécurité annulée ou expirée. Réessayez.";
  if (error instanceof Error && error.name === "InvalidStateError")
    return "Cette clé de sécurité est déjà enregistrée ou indisponible.";
  if (error instanceof Error && error.name === "SecurityError")
    return "Les clés de sécurité doivent être utilisées sur l’adresse de connexion.";
  return error instanceof Error ? error.message : "Réessayez.";
}

/** One line under "Verify your identity" that matches the inputs shown. */
export function challengeHint(
  methods: { totp: boolean; backup: boolean; securityKey: boolean },
  backup: boolean,
  failed: boolean,
) {
  if (failed) return "Impossible de charger vos méthodes de vérification.";
  if (methods.totp || methods.backup)
    return backup
      ? "Saisissez l’un de vos codes de secours."
      : "Saisissez le code à 6 chiffres de votre application d’authentification.";
  return methods.securityKey
    ? "Utilisez votre clé de sécurité pour continuer."
    : "Chargement de vos méthodes de vérification…";
}

/** Authenticator codes are often copied with a space in the middle. */
export const authenticatorCode = (value: string) => value.replace(/\s/g, "");

export function ChallengeInputs({
  methods,
  backup,
  code,
  busy,
  supported,
  onCode,
  onToggle,
  onKey,
}: {
  methods: { totp: boolean; backup: boolean; securityKey: boolean };
  backup: boolean;
  code: string;
  busy: boolean;
  supported: boolean;
  onCode: (value: string) => void;
  onToggle: () => void;
  onKey: () => void;
}) {
  const codeField = methods.totp || methods.backup;
  const keyReady = methods.securityKey && supported && !busy;
  const field = useRef<HTMLInputElement>(null);
  const keyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // This screen replaces the password form, whose button had focus. The
    // methods load after it appears, and the key button waits for `busy`.
    if (codeField) field.current?.focus();
    else if (keyReady) keyButton.current?.focus();
  }, [codeField, keyReady]);
  return (
    <>
      {codeField && (
        <TextField
          ref={field}
          label={backup ? "Code de secours" : "Code d’authentification"}
          value={code}
          onChange={(event) => onCode(event.target.value)}
          autoComplete="one-time-code"
          {...(backup ? {} : { inputMode: "numeric" as const })}
          required
        />
      )}
      {methods.totp && methods.backup && (
        <button
          type="button"
          className="auth-link"
          onClick={() => {
            onToggle();
            field.current?.focus();
          }}
        >
          {backup
            ? "Utiliser un code d’authentification"
            : "Utiliser un code de secours"}
        </button>
      )}
      {methods.securityKey &&
        (supported ? (
          <button
            ref={keyButton}
            type="button"
            className="auth-link"
            disabled={busy}
            onClick={onKey}
          >
            Utiliser une clé de sécurité
          </button>
        ) : (
          <p>Ce navigateur ne prend pas en charge les clés de sécurité.</p>
        ))}
    </>
  );
}

export function FactorSummary({
  totp,
  count,
}: {
  totp: boolean;
  count?: number;
}) {
  return (
    <>
      <p>Application d’authentification : {totp ? "activée" : "désactivée"}</p>
      {count !== undefined && <p>Codes de secours restants : {count}</p>}
    </>
  );
}

/** A password field with a button that shows or hides what was typed. */
function PasswordField(props: Omit<ComponentProps<typeof TextField>, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-password">
      <TextField {...props} type={visible ? "text" : "password"} />
      <button
        type="button"
        className="auth-link auth-reveal"
        aria-pressed={visible}
        onClick={() => setVisible(!visible)}
      >
        {visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
      </button>
    </div>
  );
}

/** Email and password of the sign-in form, with help for a lost password. */
export function CredentialFields({
  email,
  password,
  onEmail,
  onPassword,
}: {
  email: string;
  password: string;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
}) {
  return (
    <>
      <TextField
        label="Adresse e-mail (n’importe laquelle de vos adresses Esuno)"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(event) => onEmail(event.target.value)}
        required
      />
      <PasswordField
        label="Mot de passe"
        autoComplete="current-password"
        value={password}
        onChange={(event) => onPassword(event.target.value)}
        required
      />
      <p className="auth-hint">
        Mot de passe oublié ? Contactez votre administrateur.
      </p>
    </>
  );
}

/** Backup codes with ways to keep them: copy all, or save a text file. */
export function BackupCodes({ codes }: { codes: string[] }) {
  const { notify } = useToast();
  const text = `${codes.join("\n")}\n`;
  return (
    <div className="auth-backup">
      <code className="auth-secret">{codes.join("\n")}</code>
      <div className="auth-backup-actions">
        <Button
          type="button"
          variant="secondary"
          size="small"
          onClick={() => {
            void Promise.resolve()
              .then(() => navigator.clipboard.writeText(text))
              .then(
                () => notify({ message: "Codes de secours copiés." }),
                () =>
                  notify({
                    message:
                      "Copie impossible. Sélectionnez les codes pour les copier.",
                  }),
              );
          }}
        >
          Copier les codes
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="small"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([text], { type: "text/plain" }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = "esuno-backup-codes.txt";
            link.click();
            // Some browsers read the file after the click returns.
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
          }}
        >
          Télécharger (.txt)
        </Button>
      </div>
    </div>
  );
}
