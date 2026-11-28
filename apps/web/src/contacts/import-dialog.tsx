import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { DialogContent } from "../ui/dialog.tsx";
import { Glyph } from "../ui/glyphs.tsx";
import { useToast } from "../ui/toast.tsx";
import { accountId, useContactsClient } from "./clients.tsx";
import { contactsError, contactsKey, contactsQuery, type AddressBook } from "./queries.ts";

type Preview = Awaited<ReturnType<ReturnType<typeof useContactsClient>["previewImport"]>>["entries"];
const MAX_BYTES = 250_000;

/**
 * Import a vCard file: what will be added is shown first (new contacts,
 * probable duplicates, unreadable cards), then imported on confirmation.
 */
export function ImportDialog({ books, onDone }: { books: AddressBook[]; onDone: () => void }) {
  const client = useContactsClient();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const writable = books.filter((book) => book.mayWrite);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [bookId, setBookId] = useState((writable.find((book) => book.isDefault) ?? writable[0])?.id ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    setError("");
    setPreview(null);
    if (chosen.size > MAX_BYTES)
      return setError("Ce fichier dépasse 250 Ko. Divisez-le en plusieurs fichiers vCard.");
    setBusy(true);
    try {
      const text = await chosen.text();
      setFile({ name: chosen.name, text });
      setPreview((await client.previewImport({ accountId, vcard: text })).entries);
    } catch (failure) {
      setError(contactsError(failure));
    } finally {
      setBusy(false);
    }
    return undefined;
  }
  async function run() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const { state } = await queryClient.fetchQuery({ ...contactsQuery(client), staleTime: 0 });
      const result = await client.import({ accountId, bookId, vcard: file.text, state });
      await queryClient.invalidateQueries({ queryKey: contactsKey });
      notify({
        message: `${result.imported} contact(s) importé(s)${result.skipped ? `, ${result.skipped} ignoré(s)` : ""}${result.failed?.length ? `, ${result.failed.length} en échec` : ""}.`,
      });
      onDone();
    } catch (failure) {
      setError(contactsError(failure));
    } finally {
      setBusy(false);
    }
  }
  const valid = preview?.filter((entry) => entry.contact !== null) ?? [];
  const duplicates = valid.filter((entry) => entry.duplicate).length;
  const unreadable = (preview?.length ?? 0) - valid.length;
  return (
    <DialogContent title="Importer des contacts" description="Choisissez un fichier vCard (.vcf) exporté depuis Google Contacts, Apple Contacts ou Outlook." closeLabel="Fermer">
      <input
        ref={input}
        className="visually-hidden"
        type="file"
        accept=".vcf,text/vcard,text/x-vcard"
        aria-label="Choisir un fichier vCard"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <button type="button" className="import-drop" onClick={() => input.current?.click()} disabled={busy}>
        <Glyph name="upload" size={28} />
        <strong>{file ? file.name : "Choisir un fichier"}</strong>
        <small>{file ? "Choisir un autre fichier" : "Fichier .vcf de 250 Ko au maximum"}</small>
      </button>
      {preview && (
        <div className="import-summary" aria-live="polite">
          <p>
            <strong>{valid.length}</strong> contact(s) à importer
            {duplicates > 0 && <>, dont {duplicates} déjà présent(s) probablement</>}.
          </p>
          {unreadable > 0 && <p className="contact-muted">{unreadable} fiche(s) illisible(s) seront ignorées.</p>}
          {valid.length > 0 && (
            <details>
              <summary>Voir les contacts</summary>
              <ul>
                {valid.slice(0, 50).map((entry) => (
                  <li key={entry.index}>
                    {entry.contact?.name} {entry.duplicate && <em>(doublon probable)</em>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {writable.length > 1 && preview && (
        <div className="field">
          <label className="field-label" htmlFor={`${ids}-book`}>
            Ajouter au carnet
          </label>
          <select id={`${ids}-book`} className="field-input" value={bookId} onChange={(event) => setBookId(event.target.value)}>
            {writable.map((book) => (
              <option key={book.id} value={book.id}>
                {book.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button variant="secondary" onClick={onDone}>
          Annuler
        </Button>
        <Button disabled={busy || valid.length === 0 || !bookId} onClick={() => void run()}>
          {busy && preview ? "Importation…" : "Importer"}
        </Button>
      </div>
    </DialogContent>
  );
}
