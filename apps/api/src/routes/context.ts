import type { OrganizerService } from "@opensuite/core/services/invitations-outbound";
import type { PortableExportAccess } from "./portable-export.ts";
import type { InvitationService } from "@opensuite/core/services/invitations";
import type { AddressService } from "@opensuite/core/services/addresses";
import type { NotificationDispatcher } from "@opensuite/core/services/notifications";
import type { createPushStore } from "@opensuite/db";
import type { AliasService } from "@opensuite/core/services/aliases";
import type { SetupStatus } from "@opensuite/contracts";
import type { DomainService } from "./domains.ts";
import type { AccountService, Actor } from "@opensuite/core/services/accounts";
import type { ContactsService } from "@opensuite/core/services/contacts";
import type { CalendarService } from "@opensuite/core/services/calendar";
import type { CalendarImportService } from "@opensuite/core/services/migration-calendar";
import type { MailService } from "@opensuite/core/services/mail";
import type { DirectMigrationService } from "@opensuite/core/services/migration-direct";
import type { MailMigrationService } from "@opensuite/core/services/migration-mail";
import type { ReadinessService } from "@opensuite/core/services/readiness";
import type { FastifyBaseLogger } from "fastify";
import type { StorageMeter } from "../billing/storage.ts";
import type { Entitlements } from "../billing/entitlements.ts";
import type { StripeBilling } from "../billing/stripe.ts";
import type { ClaimService } from "../billing/claims.ts";

/** Per-request context handed to every procedure by the server. */
export interface ApiContext {
  readonly portableExport: PortableExportAccess | undefined;
  readonly entitlements: Entitlements | undefined;
  readonly storageMeter: StorageMeter | undefined;
  readonly billing: StripeBilling | undefined;
  readonly claims: ClaimService | undefined;
  readonly publicCheckoutLimit: () => boolean;
  readonly signedBillingLimit: (userId: string) => boolean;
  readonly claimLimit: (kind: "status" | "claim") => boolean;
  readonly push:
    | {
        /** Undefined when only native (FCM) push is configured. */
        publicKey: string | undefined;
        store: ReturnType<typeof createPushStore>;
        dispatcher: NotificationDispatcher;
      }
    | undefined;
  readonly pushCleanup: ReturnType<typeof createPushStore> | undefined;
  readonly pushSubscribeLimit: (userId: string) => boolean;
  readonly pushTestLimit: (userId: string) => boolean;
  readonly setupStatus: (() => Promise<SetupStatus>) | undefined;
  readonly setupIdentity:
    | {
        readonly handler: (request: Request) => Promise<Response>;
        readonly publicOrigin: string;
        readonly mailDomain?: string;
        readonly isMailDomain?: (
          domain: string | undefined,
        ) => Promise<boolean>;
        readonly userIdForEmail?: (email: string) => Promise<string | null>;
      }
    | undefined;
  readonly mail: MailService | undefined;
  readonly migrationMail: MailMigrationService | undefined;
  readonly migrationDirect: DirectMigrationService | undefined;
  readonly directImportCreationLimit: (userId: string) => boolean;
  readonly directImportMutationLimit: (userId: string) => boolean;
  /** Public origin of each application when they are served separately. */
  readonly vaultOrigin?: string | undefined;
  readonly productOrigins: Readonly<Record<string, string>>;
  readonly calendar: CalendarService | undefined;
  readonly calendarImport: CalendarImportService | undefined;
  readonly calendarImportPreviewLimit: (userId: string) => boolean;
  readonly calendarImportResumeLimit: (userId: string) => boolean;
  readonly contacts: ContactsService | undefined;
  readonly invitations: InvitationService | undefined;
  readonly organizer: OrganizerService | undefined;
  readonly downloads: {
    issue(
      userId: string,
      accountId: string,
      blobId: string,
      binding?: string | null,
    ): { url: string; expiresAt: string };
  };
  readonly actor: Actor | null;
  readonly boundSession: string | null;
  readonly domains: DomainService | undefined;
  readonly aliases: AliasService | undefined;
  readonly addresses: AddressService | undefined;
  readonly addressMutationLimit: (userId: string) => boolean;
  readonly aliasCreationLimit: (userId: string) => boolean;
  readonly aliasMutationLimit: (userId: string) => boolean;
  readonly audit:
    | ((event: { userId: string | null; action: string }) => Promise<void>)
    | undefined;
  readonly accounts: AccountService | undefined;
  readonly log: FastifyBaseLogger;
  readonly readiness: ReadinessService;
  readonly uptimeSeconds: () => number;
}

/** Build the mail and calendar portion of a request context. */
export function mailContext(dependencies: {
  mail?: MailService | undefined;
  calendar?: CalendarService | undefined;
  invitations?: InvitationService | undefined;
  organizer?: OrganizerService | undefined;
  portableExport?: PortableExportAccess | undefined;
}) {
  return {
    mail: dependencies.mail,
    calendar: dependencies.calendar,
    invitations: dependencies.invitations,
    organizer: dependencies.organizer,
    portableExport: dependencies.portableExport,
  };
}
