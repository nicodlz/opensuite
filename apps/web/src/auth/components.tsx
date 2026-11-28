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
import { activeLayout } from "../origins.ts";
import { auth, AuthError, hasWebAuthn, createAuthClient } from "./client.ts";
import { boundFetch } from "./bound-fetch.ts";
import { returnKey } from "./handoff.tsx";
import { inEsunoApp } from "../hub/native.ts";
import { expireSession, sessionKey, sessionQuery } from "./session-state.ts";
import {
  useBoundSession,
  useBoundSessionRotation,
  useClearBoundSession,
  useRefreshBoundSession,
  useOptionalSessionBinding,
  useBoundSessionExpiry,
} from "./session-boundary.tsx";
export { Protected } from "./protected.tsx";
export { expireSession } from "./session-state.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import {
  DropdownContent,
  DropdownMenu,
  DropdownTrigger,
  DropdownItem,
} from "../ui/dropdown-menu.tsx";
import { AccountSecurityPanel, keyAdded } from "./account-security-panel.tsx";
import {
  ChallengeInputs,
  CredentialFields,
  authenticatorCode,
  challengeHint,
  errorMessage,
} from "./security-controls.tsx";
// Vite injects the stylesheet.
// oxlint-disable-next-line import/no-unassigned-import
import "./auth.css";
// oxlint-disable-next-line import/no-unassigned-import
import "../ui/mono.css";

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
// Keep newly issued backup codes in memory across an intentional session rotation.
let pendingEnrollment: {
  binding: string;
  email: string;
  totpURI: string;
  backupCodes: string[];
} | null = null;
function useAccountIdentity() {
  const boundSession = useBoundSession();
  const optionalSession = useQuery({
    ...sessionQuery,
    enabled: boundSession === null,
  });
  const session = boundSession ?? optionalSession.data ?? null;
  const [restored] = useState(() => {
    const value = pendingEnrollment;
    pendingEnrollment = null;
    return value &&
      value.binding === session?.binding &&
      value.email === session.user.email
      ? value
      : null;
  });
  return { session, restored };
}

function useAccountMenuState() {
  const { session, restored } = useAccountIdentity();
  const [open, setOpen] = useState(
    () =>
      restored !== null ||
      new URLSearchParams(window.location.search).get("security") === "1",
  );
  const generation = useRef(0);
  const invalidateGeneration = () => {
    generation.current++;
  };
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [enrollment, setEnrollment] = useState<{
    totpURI: string;
    backupCodes: string[];
  } | null>(restored);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(
    restored
      ? "Validation en deux étapes activée. Enregistrez vos codes de secours avant de fermer."
      : "",
  );
  const [newBackupCodes, setNewBackupCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [keyName, setKeyName] = useState("");
  const client = useQueryClient();
  const refreshSession = useRefreshBoundSession();
  const binding = useOptionalSessionBinding();
  const expire = useBoundSessionExpiry();
  const accountAuth = React.useMemo(
    () =>
      binding && !import.meta.env.DEV
        ? createAuthClient(boundFetch(expire), binding)
        : auth,
    [binding, expire],
  );
  const factors = useQuery({
    queryKey: ["auth", "factors"],
    queryFn: () => accountAuth.factors(),
    enabled: open,
    retry: false,
  });
  async function refreshFactors(
    beforeReplace?: Parameters<typeof refreshSession>[0],
  ) {
    const next = await refreshSession(beforeReplace);
    // Once rotation changes the binding, the replacement boundary fetches its
    // own factors. Never issue an old-bound request with the rotated cookie.
    if (!next || next.binding === session?.binding)
      await client.invalidateQueries({ queryKey: ["auth", "factors"] });
  }
  return {
    session,
    open,
    setOpen,
    generation,
    invalidateGeneration,
    password,
    setPassword,
    code,
    setCode,
    enrollment,
    setEnrollment,
    error,
    setError,
    notice,
    setNotice,
    newBackupCodes,
    setNewBackupCodes,
    busy,
    setBusy,
    keyName,
    setKeyName,
    client,
    binding,
    expire,
    accountAuth,
    factors,
    refreshFactors,
  };
}

type AccountModel = ReturnType<typeof useAccountMenuState>;

async function manageKey(m: AccountModel, id?: string) {
  const {
    generation,
    setBusy,
    setError,
    setNotice,
    accountAuth,
    password,
    keyName,
    setNewBackupCodes,
    setKeyName,
    setPassword,
    refreshFactors,
  } = m;
  const requestGeneration = generation.current;
  setBusy(true);
  setError("");
  setNotice("");
  try {
    if (id) {
      await accountAuth.removeKey(id, password);
      if (generation.current !== requestGeneration) return;
      setNotice("Clé de sécurité retirée.");
    } else {
      const codes = await accountAuth.addKey(password, keyName);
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

async function signOut(
  m: AccountModel,
  clearBoundSession: () => void,
  navigate: ReturnType<typeof useNavigate>,
) {
  const { binding, expire, accountAuth, setError, setOpen, client } = m;
  try {
    // Best effort: the server also clears this session's push records on sign-out.
    await clearPushOnSignOut(binding ?? undefined, expire).catch(
      () => undefined,
    );
    await accountAuth.signOut();
  } catch (failure) {
    if (failure instanceof AuthError && failure.status === 401) {
      expireSession();
      return;
    }
    setError(errorMessage(failure));
    setOpen(true);
    return;
  }
  pendingEnrollment = null;
  await client.cancelQueries();
  client.clear();
  clearBoundSession();
  // Inside the Android shell, the app ends its side (push token, cookies)
  // and shows its own sign-in.
  if (nativeSignOut()) return;
  void navigate({ to: "/login" });
}

async function security(
  m: AccountModel,
  rotation: ReturnType<typeof useBoundSessionRotation>,
  action: "enable" | "verify" | "disable" | "regenerate",
) {
  const {
    generation,
    setBusy,
    setError,
    setNotice,
    accountAuth,
    password,
    setPassword,
    code,
    refreshFactors,
    enrollment,
    session,
  } = m;
  const requestGeneration = generation.current;
  const mayRotate = action === "verify" || action === "disable";
  let rotated = false;
  if (mayRotate) rotation.begin();
  setBusy(true);
  setError("");
  setNotice("");
  try {
    if (action === "enable") {
      const result = await accountAuth.enable(password);
      if (generation.current !== requestGeneration) return;
      m.setEnrollment(result);
      setPassword("");
    }
    if (action === "verify") {
      await accountAuth.verify(authenticatorCode(code), false);
      if (generation.current === requestGeneration) {
        m.setCode("");
        setNotice(
          "Validation en deux étapes activée. Enregistrez vos codes de secours avant de fermer.",
        );
      }
      await refreshFactors((next) => {
        if (
          generation.current === requestGeneration &&
          enrollment &&
          session?.user.email === next.user.email &&
          session.binding !== next.binding
        )
          pendingEnrollment = {
            ...enrollment,
            binding: next.binding,
            email: next.user.email,
          };
      });
      rotated = true;
    }
    if (action === "disable") {
      await accountAuth.disable(password);
      if (generation.current === requestGeneration) {
        setPassword("");
        m.setEnrollment(null);
        setNotice("Application d’authentification désactivée.");
      }
      await refreshFactors();
      rotated = true;
    }
    if (action === "regenerate") {
      const codes = await accountAuth.regenerateBackupCodes(password);
      if (generation.current !== requestGeneration) return;
      m.setNewBackupCodes(codes);
      setPassword("");
    }
  } catch (failure) {
    if (generation.current === requestGeneration)
      setError(errorMessage(failure));
  } finally {
    if (mayRotate) rotation.finish(rotated);
    if (generation.current === requestGeneration) setBusy(false);
  }
}

function AccountSecurityModal({
  model: m,
  rotation,
}: {
  model: AccountModel;
  rotation: ReturnType<typeof useBoundSessionRotation>;
}) {
  const {
    session,
    open,
    setOpen,
    invalidateGeneration,
    password,
    setPassword,
    code,
    setCode,
    enrollment,
    setEnrollment,
    error,
    setError,
    notice,
    newBackupCodes,
    setNewBackupCodes,
    busy,
    setBusy,
    keyName,
    setKeyName,
    factors,
  } = m;
  const runSecurity = (
    action: "enable" | "verify" | "disable" | "regenerate",
  ) => security(m, rotation, action);
  const runManageKey = (id?: string) => manageKey(m, id);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        invalidateGeneration();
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
        <AccountSecurityPanel
          factors={factors.data}
          factorsError={factors.isError}
          session={session}
          enrollment={enrollment}
          setEnrollment={setEnrollment}
          newBackupCodes={newBackupCodes}
          setNewBackupCodes={setNewBackupCodes}
          code={code}
          setCode={setCode}
          password={password}
          setPassword={setPassword}
          keyName={keyName}
          setKeyName={setKeyName}
          busy={busy}
          error={error}
          notice={notice}
          security={runSecurity}
          manageKey={runManageKey}
        />
      </DialogContent>
    </Dialog>
  );
}

export function AccountMenu({ children }: { children?: ReactNode }) {
  const m = useAccountMenuState();
  const {
    session,
    setOpen,
    invalidateGeneration,
    setEnrollment,
    setNewBackupCodes,
    setBusy,
    setError,
    setNotice,
  } = m;
  const rotation = useBoundSessionRotation();
  const clearBoundSession = useClearBoundSession();
  const navigate = useNavigate();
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
              {(session?.user.email ?? "?").charAt(0).toUpperCase()}
            </span>
          </Button>
        </DropdownTrigger>
        <DropdownContent>
          <div className="menu-label menu-account">{session?.user.email}</div>
          <DropdownItem
            className="menu-item"
            onSelect={() => {
              invalidateGeneration();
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
              void signOut(m, clearBoundSession, navigate);
            }}
          >
            Se déconnecter
          </DropdownItem>
        </DropdownContent>
      </DropdownMenu>
      <AccountSecurityModal model={m} rotation={rotation} />
    </>
  );
}
