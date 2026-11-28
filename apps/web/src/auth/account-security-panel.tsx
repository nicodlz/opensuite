import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { activeLayout, hubHref } from "../origins.ts";
import { Button } from "../ui/button.tsx";
import { TextField } from "../ui/text-field.tsx";
import { hasWebAuthn, type AuthClient, type AuthSession } from "./client.ts";
import { BackupCodes, FactorSummary } from "./security-controls.tsx";

type Factors = Awaited<ReturnType<AuthClient["factors"]>>;
/** The notice after adding a key, which keeps earlier backup codes valid. */
export const keyAdded = "Clé de sécurité ajoutée.";
type Enrollment = { totpURI: string; backupCodes: string[] };
type SecurityAction = "enable" | "verify" | "disable" | "regenerate";
export type SecurityPanelProps = {
  factors: Factors | undefined;
  factorsError: boolean;
  session: AuthSession | null;
  enrollment: Enrollment | null;
  setEnrollment: (value: Enrollment | null) => void;
  newBackupCodes: string[] | null;
  setNewBackupCodes: (value: string[] | null) => void;
  code: string;
  setCode: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  keyName: string;
  setKeyName: (value: string) => void;
  busy: boolean;
  error: string;
  notice: string;
  security: (action: SecurityAction) => Promise<void>;
  manageKey: (id?: string) => Promise<void>;
};

function EnrollmentPanel(p: SecurityPanelProps & { enrollment: Enrollment }) {
  return (
    <>
      <p>Scannez ce code QR avec votre application d’authentification :</p>
      <QRCodeSVG
        value={p.enrollment.totpURI}
        size={192}
        marginSize={4}
        bgColor="#FFFFFF"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label="Code QR de configuration de l’authentification"
      />
      <p>Ou saisissez cette clé manuellement :</p>
      <code className="auth-secret">
        {new URL(p.enrollment.totpURI).searchParams.get("secret")}
      </code>
      {p.enrollment.backupCodes.length > 0 && (
        <>
          <p>Conservez ces codes de secours en lieu sûr :</p>
          <BackupCodes codes={p.enrollment.backupCodes} />
        </>
      )}
      {!p.factors?.totp ? (
        <>
          <TextField
            label="Code d’authentification"
            value={p.code}
            onChange={(event) => p.setCode(event.target.value)}
            autoComplete="one-time-code"
            inputMode="numeric"
          />
          <Button
            disabled={p.busy || !p.code}
            onClick={() => void p.security("verify")}
          >
            Confirmer la configuration
          </Button>
        </>
      ) : (
        <Button onClick={() => p.setEnrollment(null)}>Terminé</Button>
      )}
    </>
  );
}

function SecurityKeys(p: SecurityPanelProps) {
  const disabled = p.busy || !p.password || !p.factors;
  return (
    <>
      <p>Clés de sécurité</p>
      {p.factors?.keys.map((key) => (
        <div key={key.id}>
          <p>
            {key.name} : ajoutée le{" "}
            {new Date(key.createdAt).toLocaleDateString("fr-FR")}
            {key.lastUsedAt
              ? ` ; dernière utilisation le ${new Date(key.lastUsedAt).toLocaleDateString("fr-FR")}`
              : ""}
          </p>
          <Button disabled={disabled} onClick={() => void p.manageKey(key.id)}>
            Retirer {key.name}
          </Button>
        </div>
      ))}
      {!hasWebAuthn() && (
        <p>Ce navigateur ne prend pas en charge les clés de sécurité.</p>
      )}
      {activeLayout().split && activeLayout().host !== "mail" ? (
        <a href={hubHref(activeLayout(), "/mail?security=1")}>
          Ajouter une clé de sécurité sur l’adresse de connexion
        </a>
      ) : (
        <>
          <TextField
            label="Nom de la clé de sécurité"
            value={p.keyName}
            onChange={(event) => p.setKeyName(event.target.value)}
          />
          <Button
            disabled={disabled || !p.keyName.trim() || !hasWebAuthn()}
            onClick={() => void p.manageKey()}
          >
            Ajouter une clé de sécurité
          </Button>
        </>
      )}
    </>
  );
}

function FactorPanel(p: SecurityPanelProps) {
  const disabled = p.busy || !p.password || !p.factors;
  return (
    <>
      <FactorSummary
        totp={p.factors?.totp ?? false}
        {...(p.session?.user.twoFactorEnabled && p.factors
          ? { count: p.factors.backupCodesRemaining }
          : {})}
      />
      <TextField
        label="Mot de passe actuel"
        type="password"
        autoComplete="current-password"
        description="Saisissez votre mot de passe actuel pour modifier les réglages ci-dessous."
        value={p.password}
        onChange={(event) => p.setPassword(event.target.value)}
      />
      <Button
        disabled={disabled}
        onClick={() => void p.security(p.factors?.totp ? "disable" : "enable")}
      >
        {p.factors?.totp
          ? "Désactiver l’application d’authentification"
          : "Configurer la validation en deux étapes"}
      </Button>
      <SecurityKeys {...p} />
      {p.session?.user.twoFactorEnabled && (
        <Button
          disabled={disabled}
          onClick={() => void p.security("regenerate")}
        >
          Générer de nouveaux codes de secours
        </Button>
      )}
    </>
  );
}

export function AccountSecurityPanel(p: SecurityPanelProps) {
  return (
    <div className="auth-form">
      {p.factorsError && (
        <p role="alert">
          Impossible de charger la sécurité du compte. Fermez puis rouvrez ce
          panneau pour réessayer.
        </p>
      )}
      {p.enrollment ? (
        <EnrollmentPanel {...p} enrollment={p.enrollment} />
      ) : p.newBackupCodes ? (
        <>
          <p>
            Conservez ces nouveaux codes de secours en lieu sûr.{" "}
            {p.notice !== keyAdded && "Vos anciens codes ne fonctionnent plus."}
          </p>
          <BackupCodes codes={p.newBackupCodes} />
          <Button onClick={() => p.setNewBackupCodes(null)}>Terminé</Button>
        </>
      ) : (
        <FactorPanel {...p} />
      )}
      {p.error && (
        <p role="alert" className="field-error">
          {p.error}
        </p>
      )}
      {p.notice && <output>{p.notice}</output>}
    </div>
  );
}
