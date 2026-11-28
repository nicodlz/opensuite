import type { Recipient, SuggestRecipients } from "../mail/recipients.ts";

// Synthetic address book for the development server only.
const contacts: Recipient[] = [
  { name: "Maya Chen", email: "maya@example.test" },
  { name: "Alex Rivera", email: "alex@example.test" },
  { name: "Studio Notes", email: "notes@example.test" },
  { name: "Camille Durand", email: "camille@example.test" },
  { name: "Équipe Produit", email: "produit@example.test" },
];

export const fakeRecipientSuggest: SuggestRecipients = (query) => {
  const needle = query.toLowerCase();
  return Promise.resolve(
    contacts.filter(
      (item) =>
        item.email.includes(needle) || item.name.toLowerCase().includes(needle),
    ),
  );
};
