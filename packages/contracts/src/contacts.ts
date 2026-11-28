import { oc } from "@orpc/contract";
import { z } from "zod";
import { IdSchema } from "./mail.ts";

const contactEmail = z.email({ pattern: z.regexes.unicodeEmail }).max(320);
export const ContactPhoneSchema = z.object({
  id: IdSchema.optional(),
  number: z.string(),
  contexts: z.record(z.string(), z.literal(true)).optional(),
  features: z.record(z.string(), z.literal(true)).optional(),
});
const PhoneSchema = ContactPhoneSchema.extend({
  number: z.string().min(1).max(1000),
  contexts: z.record(z.string().min(1).max(100), z.literal(true)).optional(),
  features: z.record(z.string().min(1).max(100), z.literal(true)).optional(),
});
export const ContactContentSchema = z.object({
  name: z.string().trim().min(1).max(500),
  emails: z.array(contactEmail).max(1000),
  phones: z.array(PhoneSchema).max(1000).optional(),
});
// Contacts can also be written by CardDAV clients with fields outside our
// create/import limits. Return those values without treating them as an outage.
export const ContactSchema = z.object({
  name: z.string(),
  emails: z.array(z.string()),
  phones: z.array(ContactPhoneSchema).optional(),
  id: IdSchema,
  addressBookIds: z.array(IdSchema),
});
const ContactUpdateSchema = z.object({
  name: z.string().max(250_000),
  emails: z.array(contactEmail).max(1000),
  phones: z.array(PhoneSchema).max(1000).optional(),
});
const account = z.object({ accountId: IdSchema });
const state = z.string().min(1).max(256);
const vcard = z.string().min(1).max(250_000);
const errors = {
  NOT_FOUND: { status: 404, message: "Contact not found" },
  FORBIDDEN: { status: 403, message: "Access denied" },
  VALIDATION: { status: 400, message: "Invalid contact data" },
  CONFLICT: { status: 409, message: "Address book changed" },
  TOO_MANY_REQUESTS: { status: 429, message: "Too many contacts requests" },
  UPSTREAM_UNAVAILABLE: {
    status: 503,
    message: "Contacts service unavailable",
  },
};
const p = oc.errors(errors);
const previewEntry = z.object({
  index: z.number().int().nonnegative(),
  contact: ContactContentSchema.nullable(),
  duplicate: z.boolean(),
  warnings: z.array(z.string()),
});
export const contactsContract = {
  books: p
    .route({ method: "POST", path: "/contacts/books" })
    .input(account)
    .output(
      z.object({
        books: z.array(
          z.object({
            id: IdSchema,
            name: z.string(),
            isDefault: z.boolean(),
            mayRead: z.boolean(),
            mayWrite: z.boolean(),
            mayDelete: z.boolean(),
          }),
        ),
      }),
    ),
  list: p
    .route({ method: "POST", path: "/contacts/list" })
    .input(
      account.extend({
        query: z.string().max(200).default(""),
        position: z.number().int().min(0).max(100_000).default(0),
        limit: z.number().int().min(1).max(100).default(50),
      }),
    )
    .output(
      z.object({
        contacts: z.array(ContactSchema),
        state,
        position: z.number().int(),
        total: z.number().int().nonnegative(),
      }),
    ),
  create: p
    .route({ method: "POST", path: "/contacts/create" })
    .input(
      account.extend({
        bookId: IdSchema,
        contact: ContactContentSchema,
        state,
      }),
    )
    .output(z.object({ id: IdSchema })),
  update: p
    .route({ method: "POST", path: "/contacts/update" })
    .input(
      account.extend({
        contactId: IdSchema,
        contact: ContactUpdateSchema,
        state,
      }),
    )
    .output(z.object({ success: z.literal(true) })),
  delete: p
    .route({ method: "POST", path: "/contacts/delete" })
    .input(account.extend({ contactId: IdSchema, state }))
    .output(z.object({ success: z.literal(true) })),
  previewImport: p
    .route({ method: "POST", path: "/contacts/import/preview" })
    .input(account.extend({ vcard }))
    .output(z.object({ entries: z.array(previewEntry) })),
  import: p
    .route({ method: "POST", path: "/contacts/import" })
    .input(account.extend({ bookId: IdSchema, vcard, state }))
    .output(
      z.object({
        imported: z.number().int().nonnegative(),
        skipped: z.number().int().nonnegative(),
        failed: z
          .array(
            z.object({
              index: z.number().int().nonnegative(),
              reason: z.string(),
            }),
          )
          .optional(),
      }),
    ),
  export: p
    .route({ method: "POST", path: "/contacts/export" })
    .input(account.extend({ ids: z.array(IdSchema).min(1).max(100) }))
    .output(z.object({ vcard: z.string(), warnings: z.array(z.string()) })),
  suggest: p
    .route({ method: "POST", path: "/contacts/suggest" })
    .input(
      account.extend({
        query: z.string().trim().min(1).max(200),
        limit: z.number().int().min(1).max(50).default(10),
      }),
    )
    .output(
      z.object({
        suggestions: z.array(
          z.object({
            name: z.string(),
            email: z.string(),
            source: z.enum(["contact", "recent"]),
          }),
        ),
      }),
    ),
};
export type ContactContent = z.infer<typeof ContactContentSchema>;
export type Contact = z.infer<typeof ContactSchema>;
export const contactEmailKey = (email: string) => email.trim().toLowerCase();
export type ContactRecord = {
  id: string;
  addressBookIds: Record<string, boolean>;
  name?:
    | ({ full?: string | undefined } & Record<string, unknown>)
    | null
    | undefined;
  emails?:
    | Record<string, { address: string } & Record<string, unknown>>
    | null
    | undefined;
} & Record<string, unknown>;
/** The requested phone edits cannot safely be applied to the stored card. */
export class ContactPhoneUpdateError extends Error {
  constructor() {
    super("Invalid or ambiguous phone update");
  }
}
export interface ContactCodec {
  parse(input: string):
    | {
        ok: true;
        cards: { contact: ContactContent | null; warnings: string[] }[];
      }
    | { ok: false; reason: "limit" };
  serialize(contacts: readonly ContactContent[]): string;
  content(card: ContactRecord): ContactContent;
  project(card: ContactRecord): Contact;
  create(contact: ContactContent, bookId: string): object;
  patch(card: ContactRecord, contact: ContactContent): Record<string, unknown>;
  warnings(card: ContactRecord): string[];
  preview(
    parsed: { contact: ContactContent | null; warnings: string[] }[],
    stored: ContactRecord[],
  ): {
    contact: ContactContent | null;
    warnings: string[];
    index: number;
    duplicate: boolean;
  }[];
}
