import { z } from "zod";
import {
  ContactPhoneSchema,
  ContactPhoneUpdateError,
  type ContactContent,
  type ContactRecord,
} from "@opensuite/contracts";
const pathKey = (key: string) =>
  key.replaceAll("~", "~0").replaceAll("/", "~1");
export const storedPhones = (card: ContactRecord) =>
  z
    .record(z.string(), ContactPhoneSchema.loose())
    .nullish()
    .parse(card["phones"]) ?? {};
type StoredPhones = ReturnType<typeof storedPhones>;
const matchRemainingPhone = (
  available: Set<string>,
  matches: Map<number, string>,
  unmatched: number[],
) => {
  // Only infer an edit if there is exactly one possible old and new entry.
  if (available.size === 1 && unmatched.length === 1) {
    const key = [...available][0];
    const index = unmatched[0];
    if (key !== undefined && index !== undefined) {
      matches.set(index, key);
      available.delete(key);
    }
  }
  if (
    available.size &&
    unmatched.length &&
    !(available.size === 1 && unmatched.length === 1) &&
    unmatched.some((i) => !matches.has(i))
  )
    throw new ContactPhoneUpdateError();
};
const matchPhones = (
  phones: StoredPhones,
  requested: NonNullable<ContactContent["phones"]>,
) => {
  const available = new Set(Object.keys(phones));
  const matches = new Map<number, string>();
  for (const [i, phone] of requested.entries()) {
    if (phone.id === undefined) continue;
    if (!available.has(phone.id)) throw new ContactPhoneUpdateError();
    matches.set(i, phone.id);
    available.delete(phone.id);
  }
  const requestedNumbers = new Map<string, number>();
  for (const [i, phone] of requested.entries()) {
    if (matches.has(i)) continue;
    requestedNumbers.set(
      phone.number,
      (requestedNumbers.get(phone.number) ?? 0) + 1,
    );
  }
  // Match unchanged numbers first, so reordering cannot reassign metadata.
  for (const [i, phone] of requested.entries()) {
    if (matches.has(i)) continue;
    const candidates = [...available].filter(
      (candidate) => phones[candidate]?.number === phone.number,
    );
    if (
      candidates.length > 1 ||
      (candidates.length === 1 && (requestedNumbers.get(phone.number) ?? 0) > 1)
    )
      throw new ContactPhoneUpdateError();
    const key = candidates[0];
    if (key !== undefined) {
      matches.set(i, key);
      available.delete(key);
    }
  }
  const unmatched = requested.map((_, i) => i).filter((i) => !matches.has(i));
  matchRemainingPhone(available, matches, unmatched);
  return { available, matches };
};
const patchMatchedPhone = (
  phones: StoredPhones,
  key: string,
  phone: NonNullable<ContactContent["phones"]>[number],
  patch: Record<string, unknown>,
) => {
  if (phones[key]?.number !== phone.number)
    patch[`phones/${pathKey(key)}/number`] = phone.number;
  for (const field of ["contexts", "features"] as const) {
    if (
      JSON.stringify(phones[key]?.[field] ?? {}) !==
      JSON.stringify(phone[field] ?? {})
    )
      patch[`phones/${pathKey(key)}/${field}`] = phone[field] ?? null;
  }
};
const patchPhones = (
  card: ContactRecord,
  contact: ContactContent,
  patch: Record<string, unknown>,
) => {
  const requested = contact.phones;
  if (requested === undefined) return;
  const phones = storedPhones(card);
  const { available, matches } = matchPhones(phones, requested);
  const addedPhones: Record<string, object> = {};
  for (const [i, phone] of requested.entries()) {
    const key = matches.get(i);
    if (key === undefined) {
      let generated = `opensuite${String(i)}`;
      while (
        Object.hasOwn(phones, generated) ||
        Object.hasOwn(addedPhones, generated)
      )
        generated += "x";
      const { id: _id, ...newPhone } = phone;
      addedPhones[generated] = newPhone;
      continue;
    }
    patchMatchedPhone(phones, key, phone, patch);
  }
  if (!Object.keys(phones).length && Object.keys(addedPhones).length)
    patch["phones"] = addedPhones;
  else
    for (const [key, phone] of Object.entries(addedPhones))
      patch[`phones/${pathKey(key)}`] = phone;
  for (const key of available) patch[`phones/${pathKey(key)}`] = null;
};
const protectPhoneEdits = (
  card: ContactRecord,
  contact: ContactContent,
  patch: Record<string, unknown>,
) => {
  if (contact.phones === undefined) return;
  for (const [key, phone] of Object.entries(storedPhones(card))) {
    const prefix = `phones/${pathKey(key)}`;
    const requested =
      contact.phones.find((item) => item.id === key) ??
      contact.phones.find(
        (item) => item.id === undefined && item.number === phone.number,
      );
    if (Object.hasOwn(patch, `${prefix}/number`) && requested?.id !== key)
      throw new ContactPhoneUpdateError();
    for (const field of ["contexts", "features"] as const)
      if (requested && requested[field] === undefined)
        delete patch[`${prefix}/${field}`];
  }
};
/** Apply an edit of the simple `phones` list, keeping unlisted native metadata. */
export const patchPhoneList = (
  card: ContactRecord,
  contact: ContactContent,
  patch: Record<string, unknown>,
) => {
  patchPhones(card, contact, patch);
  protectPhoneEdits(card, contact, patch);
};
const flags = (value: unknown) => {
  const entries = Object.entries(
    z.record(z.string(), z.unknown()).catch({}).parse(value),
  ).filter(([key, flag]) => key && flag === true);
  return entries.length
    ? Object.fromEntries(entries.map(([key]) => [key, true as const]))
    : undefined;
};
/**
 * The simple phone list served to clients that predate `phoneDetails`. It is
 * omitted rather than partial when a stored entry cannot be represented, so a
 * client editing the list never drops a phone it was not shown.
 */
export const wirePhones = (
  phones: unknown,
): NonNullable<ContactContent["phones"]> | undefined => {
  const entries = z
    .record(z.string(), z.record(z.string(), z.unknown()))
    .nullish()
    .catch(undefined)
    .parse(phones);
  if (!entries) return undefined;
  const list: NonNullable<ContactContent["phones"]> = [];
  for (const [id, entry] of Object.entries(entries)) {
    const number = entry["number"];
    if (typeof number !== "string" || !id) return undefined;
    const contexts = flags(entry["contexts"]);
    const features = flags(entry["features"]);
    list.push({
      id,
      number,
      ...(contexts ? { contexts } : {}),
      ...(features ? { features } : {}),
    });
  }
  return list;
};
