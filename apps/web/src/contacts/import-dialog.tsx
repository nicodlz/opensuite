import * as React from "react";
import { useState } from "react";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { useToast } from "../ui/toast.tsx";
import { previewImport, useContactWrites } from "./data.ts";

type Book = { id: string; name: string; mayWrite: boolean; isDefault: boolean };
type Preview = Awaited<ReturnType<typeof previewImport>>;

export function ImportDialog({
  open,
  books,
  onOpenChange,
}: {
  open: boolean;
  books: Book[];
  onOpenChange: (open: boolean) => void;
}) {
  const { importCards } = useContactWrites();
  const { notify } = useToast();
  const [vcard, setVcard] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const book =
    books.find((b) => b.mayWrite && b.isDefault) ??
    books.find((b) => b.mayWrite);
  function close(next: boolean) {
    if (!next) {
      setVcard(null);
      setPreview(null);
      setError(null);
    }
    onOpenChange(next);
  }
  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      setVcard(text);
      setPreview(await previewImport(text));
    } catch {
      setError("Ce fichier n’a pas pu être lu comme une vCard.");
    }
  }
  const valid = preview?.filter((entry) => entry.contact !== null) ?? [];
  const dupes = valid.filter((entry) => entry.duplicate).length;
  return (
    <Dialog open={open} onOpenChange={close}>
      {open && (
        <DialogContent
          title="Importer des contacts"
          description="Choisissez un fichier vCard (.vcf) exporté d’un autre service."
        >
          <div className="contact-editor">
            <input
              type="file"
              accept=".vcf,text/vcard,text/x-vcard"
              aria-label="Fichier vCard"
              className="field-input"
              onChange={(event) => void choose(event.target.files?.[0])}
            />
            {preview && (
              <p aria-live="polite">
                {valid.length} contact{valid.length > 1 ? "s" : ""} trouvé
                {valid.length > 1 ? "s" : ""}
                {dupes > 0 &&
                  `, dont ${dupes} déjà présent${dupes > 1 ? "s" : ""}`}
                {book && ` · ajout dans « ${book.name} »`}.
              </p>
            )}
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => close(false)}
              >
                Annuler
              </Button>
              <Button
                type="button"
                disabled={
                  !vcard || !book || valid.length === 0 || importCards.isPending
                }
                onClick={() =>
                  vcard &&
                  book &&
                  importCards.mutate(
                    { bookId: book.id, vcard },
                    {
                      onSuccess: (result) => {
                        notify({
                          message: `${result.imported} importé${result.imported > 1 ? "s" : ""}, ${result.skipped} ignoré${result.skipped > 1 ? "s" : ""}`,
                        });
                        close(false);
                      },
                      onError: () => setError("L’import a échoué. Réessayez."),
                    },
                  )
                }
              >
                {importCards.isPending ? "Import…" : "Importer"}
              </Button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
