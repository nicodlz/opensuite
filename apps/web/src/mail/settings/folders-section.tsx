import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "../../ui/icons.tsx";
import { accountId, mailKey, useMailClient } from "../client.ts";
import { NewFolderDialog } from "../mail-dialogs.tsx";
import { useCreateFolder } from "../use-create-folder.ts";
import { roleLabels, sortFolders } from "./model.ts";
import { Group, Unavailable } from "./parts.tsx";

/**
 * Lists the real folders from the server and creates new ones. The mail API
 * cannot rename, colour or delete mailboxes yet, so those are shown disabled
 * rather than saved anywhere else.
 */
export function FoldersSection() {
  const mailClient = useMailClient();
  const newFolder = useCreateFolder();
  const query = useQuery({
    queryKey: [...mailKey, "mailboxes"],
    queryFn: () => mailClient.mailboxes({ accountId }),
  });
  const boxes = sortFolders(query.data?.mailboxes ?? []);
  const system = boxes.filter((box) => box.role !== "custom");
  const custom = boxes.filter((box) => box.role === "custom");
  return (
    <>
      <Unavailable>
        Le renommage, la couleur et la suppression des dossiers arriveront avec
        la prochaine version du serveur. Vos dossiers actuels sont affichés
        ci-dessous.
      </Unavailable>
      <div className="mset-actions">
        <button type="button" className="mset-button" onClick={newFolder.start}>
          <Icon name="plus" /> Nouveau dossier
        </button>
      </div>
      {newFolder.open && (
        <NewFolderDialog
          open
          pending={newFolder.pending}
          error={newFolder.error}
          onClose={newFolder.close}
          onCreate={newFolder.submit}
        />
      )}
      {query.isPending ? (
        <output className="mset-muted">Chargement des dossiers…</output>
      ) : query.isError ? (
        <div className="mset-empty" role="alert">
          <p>Impossible de charger les dossiers.</p>
          <button
            type="button"
            className="mset-button"
            onClick={() => void query.refetch()}
          >
            Réessayer
          </button>
        </div>
      ) : (
        <>
          <Group title="Mes dossiers et libellés">
            {custom.length === 0 ? (
              <div className="mset-empty">
                <Icon name="label" size={28} />
                <p>Aucun dossier personnel pour l'instant.</p>
                <small>
                  Les dossiers vous aident à classer factures, voyages ou
                  projets.
                </small>
              </div>
            ) : (
              <ul>
                {custom.map((box) => (
                  <FolderRow key={box.id} name={box.name} total={box.total}>
                    <button
                      type="button"
                      className="mset-icon-button"
                      aria-label={`Renommer ${box.name}`}
                      disabled
                    >
                      <Icon name="edit" />
                    </button>
                    <button
                      type="button"
                      className="mset-icon-button"
                      aria-label={`Supprimer ${box.name}`}
                      disabled
                    >
                      <Icon name="trash" />
                    </button>
                  </FolderRow>
                ))}
              </ul>
            )}
          </Group>
          <Group
            title="Dossiers système"
            description="Ils ne peuvent pas être renommés ni supprimés."
          >
            <ul>
              {system.map((box) => (
                <FolderRow
                  key={box.id}
                  name={roleLabels[box.role]}
                  total={box.total}
                />
              ))}
            </ul>
          </Group>
        </>
      )}
    </>
  );
}

function FolderRow({
  name,
  total,
  children,
}: {
  name: string;
  total: number;
  children?: React.ReactNode;
}) {
  return (
    <li className="mset-option">
      <span className="mset-swatch" aria-hidden="true" />
      <span className="mset-row-text">
        <span>{name}</span>
        <small>
          {total.toLocaleString("fr")} message{total > 1 ? "s" : ""}
        </small>
      </span>
      {children}
    </li>
  );
}
