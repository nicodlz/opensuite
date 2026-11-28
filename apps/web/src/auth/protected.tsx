import * as React from "react";
import { useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { activeLayout } from "../origins.ts";
import { Button } from "../ui/button.tsx";
import { returnKey, startHandoff } from "./handoff.tsx";
import { SessionBoundary } from "./session-boundary.tsx";
import { expireSession, sessionQuery } from "./session-state.ts";

export function Protected({
  children,
  mailCache = false,
}: {
  children: ReactNode;
  mailCache?: boolean;
}) {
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
  return (
    <SessionBoundary
      key={`${session.data.binding}:${mailCache ? "mail" : "legacy"}`}
      binding={session.data.binding}
      scope={mailCache ? "mail" : "legacy"}
      session={session.data}
      onExpired={expireSession}
    >
      {children}
    </SessionBoundary>
  );
}
