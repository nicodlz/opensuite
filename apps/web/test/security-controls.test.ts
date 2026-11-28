import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChallengeInputs,
  FactorSummary,
  errorMessage,
} from "../src/auth/security-controls.tsx";

describe("account security controls", () => {
  it("explains browser cancellation and security-key errors", () => {
    expect(errorMessage(new DOMException("raw", "NotAllowedError"))).toContain(
      "annulée ou expirée",
    );
    expect(
      errorMessage(new DOMException("raw", "InvalidStateError")),
    ).toContain("déjà enregistrée");
    expect(errorMessage(new DOMException("raw", "SecurityError"))).toContain(
      "adresse de connexion",
    );
  });
  it("shows the authenticator state and remaining recovery codes", () => {
    const panel = renderToStaticMarkup(
      React.createElement(FactorSummary, { totp: false, count: 3 }),
    );
    expect(panel).toContain("Application d’authentification : ");
    expect(panel).toContain("désactivée");
    expect(panel).toContain("Codes de secours restants : ");
    expect(panel).toContain("3");
  });
  it("offers only available challenge methods and explains unsupported browsers", () => {
    const props = {
      methods: { totp: false, backup: true, securityKey: true },
      backup: true,
      code: "",
      busy: false,
      onCode: () => {},
      onToggle: () => {},
      onKey: () => {},
    };
    const supported = renderToStaticMarkup(
      React.createElement(ChallengeInputs, { ...props, supported: true }),
    );
    expect(supported).toContain("Code de secours");
    expect(supported).toContain("Utiliser une clé de sécurité");
    expect(supported).not.toContain("Code d’authentification");
    const unsupported = renderToStaticMarkup(
      React.createElement(ChallengeInputs, { ...props, supported: false }),
    );
    expect(unsupported).toContain(
      "Ce navigateur ne prend pas en charge les clés de sécurité.",
    );
    expect(unsupported).not.toContain("Utiliser une clé de sécurité");
  });
});
