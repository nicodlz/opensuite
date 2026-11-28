import { AddressesPage } from "./addresses/page.tsx";
import * as React from "react";
import {
  QueryClient,
  QueryCache,
  MutationCache,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { lazy, Suspense, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { ORPCError } from "@orpc/client";
import { AuthError } from "./auth/client.ts";
import {
  liveMigrationClients,
  MigrationClientsProvider,
} from "./migration/clients.tsx";
import { LoginPage, Protected, expireSession } from "./auth/components.tsx";
import { CallbackPage, HandoffPage, startHandoff } from "./auth/handoff.tsx";
import { activeLayout, redirectFor, rewriteFor } from "./origins.ts";
import { ExportPage, MailWithExport } from "./export/mail-entry.tsx";
import { BillingSettings } from "./billing/settings.tsx";
import { SubscribePage, WelcomePage } from "./billing/public.tsx";
import { AdminShell, StatusScreen } from "./shell/admin-shell.tsx";
import { PageLoading } from "./shell/app-shell.tsx";
import { prepareNativeShell } from "./shell/native.ts";
import {
  liveRecipientSuggest,
  RecipientSuggestProvider,
} from "./mail/recipients.ts";
import { useDocumentTitle } from "./ui/document-title.ts";
import { ToastProvider } from "./ui/toast.tsx";
import { parseDriveSearch } from "./drive/location.ts";
import { parseContactsSearch } from "./contacts/location.ts";
import {
  ContactsClientProvider,
  liveContactsClient,
} from "./contacts/clients.tsx";

// The bootstrap has already resolved the origin and selected app metadata.
const layout = activeLayout();
// A native app shell starts in its own product and hides web-only chrome.
prepareNativeShell(layout.split);
const moved = redirectFor(
  layout,
  window.location.pathname,
  window.location.search,
  window.location.hash,
);
if (moved !== null && /^https?:/.test(moved)) window.location.replace(moved);
else if (moved !== null) window.history.replaceState(null, "", moved);

const DrivePage = lazy(() =>
  import("./drive/drive-page.tsx").then((module) => ({
    default: module.DrivePage,
  })),
);
const CalendarPage = lazy(() =>
  import("./calendar/calendar-page.tsx").then((module) => ({
    default: module.CalendarPage,
  })),
);
const VaultPage = lazy(() =>
  import("./vault/vault-page.tsx").then((module) => ({
    default: module.VaultPage,
  })),
);
const SetupPage = lazy(() =>
  import("./setup/setup-page.tsx").then((module) => ({
    default: module.SetupPage,
  })),
);
const HubPage = lazy(() =>
  import("./hub/hub-page.tsx").then((module) => ({
    default: module.HubPage,
  })),
);
const SettingsPage = lazy(() =>
  import("./hub/settings-page.tsx").then((module) => ({
    default: module.SettingsPage,
  })),
);
const MigrationPage = lazy(() =>
  import("./migration/migration-page.tsx").then((module) => ({
    default: module.MigrationPage,
  })),
);
const MigrationWizard = lazy(() =>
  import("./migration/wizard.tsx").then((module) => ({
    default: module.MigrationWizard,
  })),
);
const MigrationJobPage = lazy(() =>
  import("./migration/job-page.tsx").then((module) => ({
    default: module.MigrationJobPage,
  })),
);
const MigrationOffer = lazy(() =>
  import("./migration/offer.tsx").then((module) => ({
    default: module.MigrationOffer,
  })),
);
// The development server uses synthetic migrations; production builds never
// include them.
const recipientSuggest = import.meta.env.DEV
  ? (await import("./dev-data/recipients.ts")).fakeRecipientSuggest
  : liveRecipientSuggest();
const migrationClients = import.meta.env.DEV
  ? (await import("./dev-data/migration.ts")).fakeMigrationClients
  : liveMigrationClients();
const ContactsPage = lazy(() =>
  import("./contacts/contacts-page.tsx").then((module) => ({
    default: module.ContactsPage,
  })),
);
// The development server uses a synthetic address book; production builds
// never include it.
const contactsClient = import.meta.env.DEV
  ? (await import("./dev-data/contacts.ts")).fakeContactsClient
  : liveContactsClient();
const MailSettingsPage = lazy(() =>
  import("./mail/settings/settings-page.tsx").then((module) => ({
    default: module.MailSettingsPage,
  })),
);
const DomainsPage = lazy(() =>
  import("./domains/domains-page.tsx").then((module) => ({
    default: module.DomainsPage,
  })),
);

function onRequestError(error: unknown) {
  if (
    (error instanceof ORPCError || error instanceof AuthError) &&
    error.status === 401
  )
    expireSession();
}
const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: onRequestError }),
  mutationCache: new MutationCache({ onError: onRequestError }),
  defaultOptions: {
    queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: true },
  },
});

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>;
}
/** Browser tab title for routes that have no application shell. */
function Titled({ title, children }: { title: string; children: ReactNode }) {
  useDocumentTitle(`${title} · Esuno`);
  return children;
}

const rootRoute = createRootRoute({ component: Outlet });
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => <StatusScreen home />,
});
const statusRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/status",
  component: () => <StatusScreen home={false} />,
});
const handoffRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth/handoff",
  component: () => (
    <Titled title="Connexion en cours">
      <HandoffPage />
    </Titled>
  ),
});
const callbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth/callback",
  component: () => (
    <Titled title="Connexion en cours">
      <CallbackPage />
    </Titled>
  ),
});
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: () => (
    <Titled title="Connexion">
      <LoginPage />
    </Titled>
  ),
});
const hubRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/hub",
  component: () => (
    <Protected>
      <Lazy>
        <HubPage />
      </Lazy>
    </Protected>
  ),
});
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: () => (
    <Protected>
      <Lazy>
        <SettingsPage />
      </Lazy>
    </Protected>
  ),
});
const addressesSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/addresses",
  component: () => (
    <Protected>
      <AddressesPage />
    </Protected>
  ),
});
const exportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/export",
  component: () => (
    <Protected>
      <Lazy>
        <ContactsClientProvider value={contactsClient}>
          <ExportPage />
        </ContactsClientProvider>
      </Lazy>
    </Protected>
  ),
});
const billingSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/billing",
  component: () => (
    <Protected>
      <BillingSettings />
    </Protected>
  ),
});
const subscribeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/subscribe",
  component: () => (
    <Titled title="Choose a plan">
      <SubscribePage />
    </Titled>
  ),
});
const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/welcome",
  component: () => (
    <Titled title="Welcome">
      <WelcomePage />
    </Titled>
  ),
});
const migrationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/migration",
  component: () => (
    <Protected>
      <Lazy>
        <MigrationPage />
      </Lazy>
    </Protected>
  ),
});
const migrationWizardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/migration/new",
  component: () => (
    <Protected>
      <Lazy>
        <MigrationWizard />
      </Lazy>
    </Protected>
  ),
});
const migrationJobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/migration/$kind/$jobId",
  component: () => (
    <Protected>
      <Lazy>
        <MigrationJobPage />
      </Lazy>
    </Protected>
  ),
});
const mailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/mail",
  component: () => (
    <Protected>
      <MailWithExport />
      <Suspense fallback={null}>
        <MigrationOffer />
      </Suspense>
    </Protected>
  ),
});
const mailSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/mail/settings",
  component: () => (
    <Protected>
      <Lazy>
        <MailSettingsPage />
      </Lazy>
    </Protected>
  ),
});
const mailSettingsSectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/mail/settings/$section",
  component: function MailSettingsSection() {
    const { section } = mailSettingsSectionRoute.useParams();
    return (
      <Protected>
        <Lazy>
          <MailSettingsPage section={section} />
        </Lazy>
      </Protected>
    );
  },
});
const calendarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/calendar",
  component: () => (
    <Protected>
      <Lazy>
        <CalendarPage />
      </Lazy>
    </Protected>
  ),
});
const contactsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/contacts",
  validateSearch: parseContactsSearch,
  component: () => (
    <Protected>
      <Lazy>
        <ContactsClientProvider value={contactsClient}>
          <ContactsPage />
        </ContactsClientProvider>
      </Lazy>
    </Protected>
  ),
});
const driveRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/drive",
  validateSearch: parseDriveSearch,
  component: () => (
    <Protected>
      <Lazy>
        <DrivePage />
      </Lazy>
    </Protected>
  ),
});
const vaultRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vault",
  component: () => (
    <Protected>
      <Lazy>
        <VaultPage page="home" />
      </Lazy>
    </Protected>
  ),
});
const vaultGeneratorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vault/generator",
  component: () => (
    <Protected>
      <Lazy>
        <VaultPage page="generator" />
      </Lazy>
    </Protected>
  ),
});
const vaultClientsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vault/clients",
  component: () => (
    <Protected>
      <Lazy>
        <VaultPage page="clients" />
      </Lazy>
    </Protected>
  ),
});
const vaultAliasesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vault/aliases",
  component: () => (
    <Protected>
      <Lazy>
        <VaultPage page="aliases" />
      </Lazy>
    </Protected>
  ),
});
const domainsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/domains",
  component: () => (
    <Protected>
      <AdminShell>
        <Lazy>
          <DomainsPage />
        </Lazy>
      </AdminShell>
    </Protected>
  ),
});
const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  component: () => (
    <Protected>
      <AdminShell>
        <Lazy>
          <SetupPage />
        </Lazy>
      </AdminShell>
    </Protected>
  ),
});
const rewrite = rewriteFor(layout);
const router = createRouter({
  ...(rewrite === undefined ? {} : { rewrite }),
  routeTree: rootRoute.addChildren([
    indexRoute,
    statusRoute,
    handoffRoute,
    callbackRoute,
    loginRoute,
    hubRoute,
    settingsRoute,
    billingSettingsRoute,
    exportRoute,
    addressesSettingsRoute,
    migrationRoute,
    migrationWizardRoute,
    migrationJobRoute,
    subscribeRoute,
    welcomeRoute,
    mailRoute,
    mailSettingsRoute,
    mailSettingsSectionRoute,
    calendarRoute,
    contactsRoute,
    driveRoute,
    vaultRoute,
    vaultGeneratorRoute,
    vaultClientsRoute,
    vaultAliasesRoute,
    domainsRoute,
    setupRoute,
  ]),
});
window.addEventListener("opensuite-session-expired", () => {
  void queryClient.cancelQueries().then(() => {
    queryClient.clear();
    // Sibling origins sign in again through the sign-in origin.
    if (layout.split && layout.host !== "mail" && startHandoff())
      return undefined;
    return router.navigate({ to: "/login" });
  });
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
const root = document.getElementById("root");
if (!root) throw new Error("Root element missing");
// A move to another origin is already under way; do not start this one.
if (moved === null || !/^https?:/.test(moved))
  createRoot(root).render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MigrationClientsProvider value={migrationClients}>
          <RecipientSuggestProvider value={recipientSuggest}>
            <RouterProvider router={router} />
          </RecipientSuggestProvider>
        </MigrationClientsProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
