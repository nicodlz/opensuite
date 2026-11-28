import { clearPushOnSignOut } from "../push/client.ts";
import { nativeSignOut } from "../shell/esuno-app.ts";
import * as React from "react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { activeLayout, hubHref } from "../origins.ts";
import { auth, AuthError, hasWebAuthn } from "./client.ts";
import { returnKey, startHandoff } from "./handoff.tsx";
import { inEsunoApp } from "../hub/native.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import {
  DropdownContent,
  DropdownMenu,
  DropdownTrigger,
  DropdownItem,
} from "../ui/dropdown-menu.tsx";
import { TextField } from "../ui/text-field.tsx";
import { QRCodeSVG } from "qrcode.react";
import {
  BackupCodes,
  ChallengeInputs,
  CredentialFields,
  FactorSummary,
  authenticatorCode,
  challengeHint,
  errorMessage,
} from "./security-controls.tsx";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./auth.css";
// oxlint-disable-next-line import/no-unassigned-import
import "../ui/mono.css";

const sessionKey = ["auth", "session"];
const keyAdded = "Clé de sécurité ajoutée.";
const sessionQuery = {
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
export function Protected({ children }: { children: ReactNode }) {
  const session = useQuery(sessionQuery);
  const navigate = useNavigate();
  const hadSession = useRef(false);
  useEffect(() => {
    if (session.data) hadSession.current = true;
    if (session.isSuccess && session.data === null) {
      const layout = activeLayout();
      if (layout.split && layout.host !== "mail") {
        // Sibling origins obtain their session from the sign-in origin;
        // after repeated failures, fall back to its sign-in page.
        if (!startHandoff()) window.location.assign(`${layout.hub}/login`);
      } else if (hadSession.current) expireSession();
      else {
        if (window.location.pathname === "/settings/billing")
          sessionStorage.setItem(
            returnKey,
            `${window.location.pathname}${window.location.search}`,
          );
        void navigate({ to: "/login" });
      }
    }
  }, [session.isSuccess, session.data, navigate]);
  if (session.isPending)
    return (
      <main className="auth-loading">
        <output className="id-spinner">Vérification de votre session…</output>
      </main>
    );
  if (session.isError)
    return (
      <main className="auth-loading" role="alert">
        Impossible de vérifier votre session.{" "}
        <Button
          onClick={() => {
            void session.refetch();
          }}
        >
          Réessayer
        </Button>
      </main>
    );
  if (session.data === null) return null;
  return <>{children}</>;
}
export function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState(false);
  const [backup, setBackup] = useState(false);
  const [methods, setMethods] = useState({
    totp: false,
    securityKey: false,
    backup: false,
  });
  const [methodsError, setMethodsError] = useState(false);
  async function loadMethods() {
    setMethodsError(false);
    try {
      const available = await auth.methods();
      setMethods(available);
      setBackup(!available.totp && available.backup);
    } catch {
      setMethodsError(true);
    }
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expired] = useState(() => {
    const value = sessionStorage.getItem("auth-session-expired") === "1";
    sessionStorage.removeItem("auth-session-expired");
    return value;
  });
  const client = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    // Only the sign-in origin shows the sign-in form.
    const layout = activeLayout();
    if (layout.split && layout.host !== "mail")
      window.location.replace(`${layout.hub}/login`);
  }, []);
  async function completeSignIn() {
    const session = await auth.session();
    if (session === null)
      throw new Error("Impossible d’ouvrir une session. Reconnectez-vous.");
    client.setQueryData(sessionKey, session);
    const pending = sessionStorage.getItem(returnKey);
    sessionStorage.removeItem(returnKey);
    if (
      pending?.startsWith("/auth/handoff?") ||
      pending?.startsWith("/settings/billing?billing=")
    ) {
      window.location.assign(pending);
      return;
    }
    // The Android "esuno" app is the sign-in place for every application.
    void navigate({ to: inEsunoApp() ? "/hub" : "/mail" });
  }
  async function useSecurityKey() {
    setBusy(true);
    setError("");
    try {
      await auth.verifyKey();
      await completeSignIn();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (challenge)
        await auth.verify(backup ? code : authenticatorCode(code), backup);
      else {
        const result = await auth.signIn(email, password);
        if (result.twoFactorRedirect) {
          setPassword("");
          setChallenge(true);
          await loadMethods();
          return;
        }
      }
      await completeSignIn();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  // Other origins never show the form: typing there would race the move.
  const here = activeLayout();
  if (here.split && here.host !== "mail")
    return (
      <main className="auth-loading">
        <output className="id-spinner">Redirection vers la connexion…</output>
      </main>
    );
  return (
    <main className="auth-page esuno-mono id-screen">
      <div className="auth-card id-card">
        <div className="brand">
          <img className="brand-mark" src="/mark.svg" alt="" />
          Esuno
        </div>
        <h1>{challenge ? "Vérifiez votre identité" : "Connexion"}</h1>
        <p>
          {expired
            ? "Votre session a expiré. Reconnectez-vous pour continuer."
            : challenge
              ? challengeHint(methods, backup, methodsError)
              : "Un seul compte pour Mail, Drive, Agenda et Contacts."}
        </p>
        <form
          onSubmit={(event) => {
            void submit(event);
          }}
          className="auth-form"
        >
          {challenge ? (
            <ChallengeInputs
              methods={methods}
              backup={backup}
              code={code}
              busy={busy}
              supported={hasWebAuthn()}
              onCode={setCode}
              onToggle={() => {
                setBackup(!backup);
                setCode("");
              }}
              onKey={() => {
                void useSecurityKey();
              }}
            />
          ) : (
            <CredentialFields
              email={email}
              password={password}
              onEmail={setEmail}
              onPassword={setPassword}
            />
          )}
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          {challenge && methodsError && (
            <button
              type="button"
              className="auth-link"
              onClick={() => {
                void loadMethods();
              }}
            >
              Recharger les méthodes de vérification
            </button>
          )}
          {challenge && (
            <button
              type="button"
              className="auth-link"
              onClick={() => {
                void auth
                  .signOut()
                  .then(() => {
                    setChallenge(false);
                    setPassword("");
                    setCode("");
                    setError("");
                    setMethods({
                      totp: false,
                      securityKey: false,
                      backup: false,
                    });
                    setMethodsError(false);
                    return undefined;
                  })
                  .catch((failure: unknown) => setError(errorMessage(failure)));
              }}
            >
              Utiliser un autre compte
            </button>
          )}
          {(!challenge || methods.totp || methods.backup) && (
            <Button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="id-submit"
            >
              {busy && <span className="id-dot" aria-hidden="true" />}
              {busy ? "Patientez…" : challenge ? "Vérifier" : "Se connecter"}
            </Button>
          )}
        </form>
        {!challenge && (
          <p className="id-keep">
            Vous restez connecté sur cet appareil jusqu’à la déconnexion. Sur un
            ordinateur partagé, pensez à vous déconnecter.
          </p>
        )}
      </div>
      <p className="id-foot">Esuno · Mail · Drive · Agenda · Contacts</p>
    </main>
  );
}
export function AccountMenu({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(
    () => new URLSearchParams(window.location.search).get("security") === "1",
  );
  const generation = useRef(0);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [enrollment, setEnrollment] = useState<{
    totpURI: string;
    backupCodes: string[];
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [newBackupCodes, setNewBackupCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [keyName, setKeyName] = useState("");
  const client = useQueryClient();
  const navigate = useNavigate();
  const session = useQuery(sessionQuery);
  const factors = useQuery({
    queryKey: ["auth", "factors"],
    queryFn: () => auth.factors(),
    enabled: open,
    retry: false,
  });
  async function refreshFactors() {
    await Promise.all([
      client.invalidateQueries({ queryKey: sessionKey }),
      client.invalidateQueries({ queryKey: ["auth", "factors"] }),
    ]);
  }
  async function manageKey(id?: string) {
    const requestGeneration = generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (id) {
        await auth.removeKey(id, password);
        if (generation.current !== requestGeneration) return;
        setNotice("Clé de sécurité retirée.");
      } else {
        const codes = await auth.addKey(password, keyName);
        if (generation.current !== requestGeneration) return;
        if (codes.length) setNewBackupCodes(codes);
        setKeyName("");
        setNotice(keyAdded);
      }
      setPassword("");
      await refreshFactors();
    } catch (failure) {
      if (generation.current === requestGeneration)
        setError(errorMessage(failure));
    } finally {
      if (generation.current === requestGeneration) setBusy(false);
    }
  }
  async function signOut() {
    try {
      // Best effort: the server also clears this session's push records on sign-out.
      await clearPushOnSignOut().catch(() => undefined);
      await auth.signOut();
    } catch (failure) {
      if (failure instanceof AuthError && failure.status === 401) {
        expireSession();
        return;
      }
      setError(errorMessage(failure));
      setOpen(true);
      return;
    }
    await client.cancelQueries();
    client.clear();
    // Inside the Android shell, the app ends its side (push token, cookies)
    // and shows its own sign-in.
    if (nativeSignOut()) return;
    void navigate({ to: "/login" });
  }
  async function security(
    action: "enable" | "verify" | "disable" | "regenerate",
  ) {
    const requestGeneration = generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "enable") {
        const result = await auth.enable(password);
        if (generation.current !== requestGeneration) return;
        setEnrollment(result);
        setPassword("");
      }
      if (action === "verify") {
        await auth.verify(authenticatorCode(code), false);
        if (generation.current !== requestGeneration) return;
        setCode("");
        setNotice(
          "Validation en deux étapes activée. Enregistrez vos codes de secours avant de fermer.",
        );
        await refreshFactors();
      }
      if (action === "disable") {
        await auth.disable(password);
        if (generation.current !== requestGeneration) return;
        setPassword("");
        setEnrollment(null);
        setNotice("Application d’authentification désactivée.");
        await refreshFactors();
      }
      if (action === "regenerate") {
        const codes = await auth.regenerateBackupCodes(password);
        if (generation.current !== requestGeneration) return;
        setNewBackupCodes(codes);
        setPassword("");
      }
    } catch (failure) {
      if (generation.current === requestGeneration)
        setError(errorMessage(failure));
    } finally {
      if (generation.current === requestGeneration) setBusy(false);
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownTrigger asChild>
          <Button
            variant="ghost"
            size="small"
            className="shell-avatar-button"
            aria-label="Menu du compte"
          >
            <span className="avatar" aria-hidden="true">
              {(session.data?.user.email ?? "?").charAt(0).toUpperCase()}
            </span>
          </Button>
        </DropdownTrigger>
        <DropdownContent>
          <div className="menu-label menu-account">
            {session.data?.user.email}
          </div>
          <DropdownItem
            className="menu-item"
            onSelect={() => {
              generation.current++;
              setEnrollment(null);
              setNewBackupCodes(null);
              setBusy(false);
              setOpen(true);
              setError("");
              setNotice("");
            }}
          >
            Sécurité du compte
          </DropdownItem>
          {children && (
            <>
              <div className="menu-separator" />
              {children}
              <div className="menu-separator" />
            </>
          )}
          <DropdownItem
            className="menu-item"
            onSelect={() => {
              void signOut();
            }}
          >
            Se déconnecter
          </DropdownItem>
        </DropdownContent>
      </DropdownMenu>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          generation.current++;
          setOpen(value);
          setEnrollment(null);
          setNewBackupCodes(null);
          setBusy(false);
          if (!value) {
            setPassword("");
            setCode("");
            setEnrollment(null);
            setNewBackupCodes(null);
            setError("");
          }
        }}
      >
        <DialogContent
          title="Sécurité du compte"
          description="La validation en deux étapes est facultative. Gérez votre application d’authentification et vos codes de secours."
          closeLabel="Fermer"
        >
          <div className="auth-form">
            {factors.isError && (
              <p role="alert">
                Impossible de charger la sécurité du compte. Fermez puis rouvrez ce
                panneau pour réessayer.
              </p>
            )}
            {enrollment ? (
              <>
                <p>Scannez ce code QR avec votre application d’authentification :</p>
                <QRCodeSVG
                  value={enrollment.totpURI}
                  size={192}
                  marginSize={4}
                  bgColor="#FFFFFF"
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                  role="img"
                  aria-label="Code QR de configuration de l’authentification"
                />
                <p>Ou saisissez cette clé manuellement :</p>
                <code className="auth-secret">
                  {new URL(enrollment.totpURI).searchParams.get("secret")}
                </code>
                {enrollment.backupCodes.length > 0 ? (
                  <>
                    <p>Conservez ces codes de secours en lieu sûr :</p>
                    <BackupCodes codes={enrollment.backupCodes} />
                  </>
                ) : null}
                {!factors.data?.totp ? (
                  <>
                    <TextField
                      label="Code d’authentification"
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      autoComplete="one-time-code"
                      inputMode="numeric"
                    />
                    <Button
                      disabled={busy || !code}
                      onClick={() => {
                        void security("verify");
                      }}
                    >
                      Confirmer la configuration
                    </Button>
                  </>
                ) : (
                  <Button onClick={() => setEnrollment(null)}>Terminé</Button>
                )}
              </>
            ) : newBackupCodes ? (
              <>
                <p>
                  Conservez ces nouveaux codes de secours en lieu sûr.{" "}
                  {notice !== keyAdded &&
                    "Vos anciens codes ne fonctionnent plus."}
                </p>
                <BackupCodes codes={newBackupCodes} />
                <Button onClick={() => setNewBackupCodes(null)}>Terminé</Button>
              </>
            ) : (
              <>
                <FactorSummary
                  totp={factors.data?.totp ?? false}
                  {...(session.data?.user.twoFactorEnabled && factors.data
                    ? { count: factors.data.backupCodesRemaining }
                    : {})}
                />
                <TextField
                  label="Mot de passe actuel"
                  type="password"
                  autoComplete="current-password"
                  description="Saisissez votre mot de passe actuel pour modifier les réglages ci-dessous."
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <Button
                  disabled={busy || !password || !factors.data}
                  onClick={() => {
                    void security(factors.data?.totp ? "disable" : "enable");
                  }}
                >
                  {factors.data?.totp
                    ? "Désactiver l’application d’authentification"
                    : "Configurer la validation en deux étapes"}
                </Button>
                <p>Clés de sécurité</p>
                {factors.data?.keys.map((key) => (
                  <div key={key.id}>
                    <p>
                      {key.name} : ajoutée le{" "}
                      {new Date(key.createdAt).toLocaleDateString("fr-FR")}
                      {key.lastUsedAt
                        ? ` ; dernière utilisation le ${new Date(key.lastUsedAt).toLocaleDateString("fr-FR")}`
                        : ""}
                    </p>
                    <Button
                      disabled={busy || !password || !factors.data}
                      onClick={() => {
                        void manageKey(key.id);
                      }}
                    >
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
                      value={keyName}
                      onChange={(event) => setKeyName(event.target.value)}
                    />
                    <Button
                      disabled={
                        busy ||
                        !password ||
                        !keyName.trim() ||
                        !hasWebAuthn() ||
                        !factors.data
                      }
                      onClick={() => {
                        void manageKey();
                      }}
                    >
                      Ajouter une clé de sécurité
                    </Button>
                  </>
                )}
                {session.data?.user.twoFactorEnabled && (
                  <Button
                    disabled={busy || !password || !factors.data}
                    onClick={() => {
                      void security("regenerate");
                    }}
                  >
                    Générer de nouveaux codes de secours
                  </Button>
                )}
              </>
            )}
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
            {notice && <output>{notice}</output>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
