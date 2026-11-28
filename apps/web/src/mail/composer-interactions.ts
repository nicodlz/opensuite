import {
  useCallback,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";

const hasFiles = (event: DragEvent) =>
  event.dataTransfer?.types.includes("Files") ?? false;

export function sendBlockReason(
  conversionRequired: boolean,
  uploading: number,
  failedUploads: number,
) {
  if (conversionRequired)
    return "Vérifiez le contenu HTML existant avant l’envoi.";
  if (uploading) return "Attendez la fin de l’envoi des pièces jointes.";
  if (failedUploads)
    return "Réessayez ou retirez les pièces jointes en échec avant l’envoi.";
  return "";
}

type ComposerActions = {
  send: () => Promise<void>;
  upload: (files: Iterable<File>) => Promise<unknown>;
  onMinimize: (value: boolean) => void;
  expanded: boolean;
};

export function useComposerSection(
  latest: RefObject<ComposerActions>,
  setDragging: Dispatch<SetStateAction<boolean>>,
  setExpanded: Dispatch<SetStateAction<boolean>>,
) {
  // Native listeners keep the section a plain landmark for assistive tech.
  return useCallback(
    (section: HTMLElement | null) => {
      if (!section) return undefined;
      const controller = new AbortController();
      const options = { signal: controller.signal };
      section.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            if (!event.repeat) void latest.current.send();
          } else if (event.key === "Escape") {
            event.preventDefault();
            if (latest.current.expanded) setExpanded(false);
            else latest.current.onMinimize(true);
          }
        },
        options,
      );
      section.addEventListener(
        "dragenter",
        (event) => {
          if (hasFiles(event)) setDragging(true);
        },
        options,
      );
      section.addEventListener(
        "dragover",
        (event) => {
          if (!hasFiles(event) || !event.dataTransfer) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        },
        options,
      );
      section.addEventListener(
        "dragleave",
        (event) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !section.contains(event.relatedTarget)
          )
            setDragging(false);
        },
        options,
      );
      section.addEventListener(
        "drop",
        (event) => {
          if (!hasFiles(event) || !event.dataTransfer) return;
          event.preventDefault();
          setDragging(false);
          void latest.current.upload(event.dataTransfer.files);
        },
        options,
      );
      return () => controller.abort();
    },
    [latest, setDragging, setExpanded],
  );
}
