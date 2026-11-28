import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { activeLayout, hubHref } from "../origins.ts";
import { Button } from "../ui/button.tsx";
import { TextField } from "../ui/text-field.tsx";
import { hasWebAuthn, type AuthClient, type AuthSession } from "./client.ts";
import { BackupCodes, FactorSummary } from "./security-controls.tsx";

type Factors = Awaited<ReturnType<AuthClient["factors"]>>;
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
      <p>Scan this QR code with your authenticator app:</p>
      <QRCodeSVG
        value={p.enrollment.totpURI}
        size={192}
        marginSize={4}
        bgColor="#FFFFFF"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label="Authenticator setup QR code"
      />
      <p>Or enter this secret manually:</p>
      <code className="auth-secret">
        {new URL(p.enrollment.totpURI).searchParams.get("secret")}
      </code>
      {p.enrollment.backupCodes.length > 0 && (
        <>
          <p>Save these backup codes somewhere safe:</p>
          <BackupCodes codes={p.enrollment.backupCodes} />
        </>
      )}
      {!p.factors?.totp ? (
        <>
          <TextField
            label="Authenticator code"
            value={p.code}
            onChange={(event) => p.setCode(event.target.value)}
            autoComplete="one-time-code"
            inputMode="numeric"
          />
          <Button
            disabled={p.busy || !p.code}
            onClick={() => void p.security("verify")}
          >
            Confirm setup
          </Button>
        </>
      ) : (
        <Button onClick={() => p.setEnrollment(null)}>Done</Button>
      )}
    </>
  );
}

function SecurityKeys(p: SecurityPanelProps) {
  const disabled = p.busy || !p.password || !p.factors;
  return (
    <>
      <p>Security keys</p>
      {p.factors?.keys.map((key) => (
        <div key={key.id}>
          <p>
            {key.name} — Added {new Date(key.createdAt).toLocaleDateString()}
            {key.lastUsedAt
              ? `; last used ${new Date(key.lastUsedAt).toLocaleDateString()}`
              : ""}
          </p>
          <Button disabled={disabled} onClick={() => void p.manageKey(key.id)}>
            Remove {key.name}
          </Button>
        </div>
      ))}
      {!hasWebAuthn() && (
        <p>Security keys are not supported by this browser.</p>
      )}
      {activeLayout().split && activeLayout().host !== "mail" ? (
        <a href={hubHref(activeLayout(), "/mail?security=1")}>
          Add security key on the sign-in address
        </a>
      ) : (
        <>
          <TextField
            label="Security key name"
            value={p.keyName}
            onChange={(event) => p.setKeyName(event.target.value)}
          />
          <Button
            disabled={disabled || !p.keyName.trim() || !hasWebAuthn()}
            onClick={() => void p.manageKey()}
          >
            Add security key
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
        label="Current password"
        type="password"
        autoComplete="current-password"
        description="Enter your current password to change the settings below."
        value={p.password}
        onChange={(event) => p.setPassword(event.target.value)}
      />
      <Button
        disabled={disabled}
        onClick={() => void p.security(p.factors?.totp ? "disable" : "enable")}
      >
        {p.factors?.totp
          ? "Disable authenticator app"
          : "Set up two-factor authentication"}
      </Button>
      <SecurityKeys {...p} />
      {p.session?.user.twoFactorEnabled && (
        <Button
          disabled={disabled}
          onClick={() => void p.security("regenerate")}
        >
          Regenerate backup codes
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
          Could not load account security. Close and reopen this panel to try
          again.
        </p>
      )}
      {p.enrollment ? (
        <EnrollmentPanel {...p} enrollment={p.enrollment} />
      ) : p.newBackupCodes ? (
        <>
          <p>
            Save these new backup codes somewhere safe.{" "}
            {p.notice !== "Security key added." &&
              "Your previous codes no longer work."}
          </p>
          <BackupCodes codes={p.newBackupCodes} />
          <Button onClick={() => p.setNewBackupCodes(null)}>Done</Button>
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
