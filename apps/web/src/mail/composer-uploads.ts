import type { mailContract } from "@opensuite/contracts";
import type { ContractRouterClient } from "@orpc/contract";
import {
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  formatSize,
  type Attachment,
  type FailedAttachment,
} from "./composer-parts.tsx";

type UploadOptions = {
  client: ContractRouterClient<typeof mailContract>;
  accountId: string;
  working: RefObject<boolean>;
  onUploaded: (attachment: Attachment) => void;
  setError: Dispatch<SetStateAction<string>>;
  setStatus: Dispatch<SetStateAction<string>>;
};

function readBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (typeof reader.result === "string")
        resolve(reader.result.replace(/^data:[^,]*,/, ""));
      else reject(new Error("Read failed"));
    });
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("Read failed")),
    );
    reader.readAsDataURL(file);
  });
}

export function useComposerUploads(options: UploadOptions) {
  const [uploading, setUploading] = useState(0);
  const uploadsInFlight = useRef(0);
  const [failedUploads, setFailedUploads] = useState<FailedAttachment[]>([]);
  const failedRef = useRef<FailedAttachment[]>([]);
  const nextId = useRef(0);
  function updateFailed(
    update: (items: FailedAttachment[]) => FailedAttachment[],
  ) {
    const next = update(failedRef.current);
    failedRef.current = next;
    setFailedUploads(next);
  }
  async function uploadOne(file: File, failedId?: number) {
    try {
      const result = await options.client.upload({
        accountId: options.accountId,
        name: file.name,
        type: file.type || "application/octet-stream",
        base64: await readBase64(file),
      });
      options.onUploaded({
        blobId: result.blobId,
        name: file.name,
        size: file.size,
      });
      if (failedId !== undefined)
        updateFailed((items) => items.filter((item) => item.id !== failedId));
      options.setStatus(`${file.name} joint (${formatSize(file.size)})`);
      options.setError((current) =>
        current === `Impossible d’envoyer ${file.name}.` ? "" : current,
      );
    } catch {
      if (failedId === undefined) {
        const id = nextId.current++;
        updateFailed((items) => [...items, { id, file }]);
      }
      options.setError(`Impossible d’envoyer ${file.name}.`);
    } finally {
      uploadsInFlight.current -= 1;
      setUploading(uploadsInFlight.current);
    }
  }
  function upload(files: Iterable<File>) {
    if (options.working.current) return Promise.resolve([]);
    const normalized = Array.from(files, (file, index) =>
      file.name.trim()
        ? file
        : new File([file], `pasted-file-${index + 1}`, { type: file.type }),
    );
    uploadsInFlight.current += normalized.length;
    setUploading(uploadsInFlight.current);
    return Promise.all(normalized.map((file) => uploadOne(file)));
  }
  function retryUpload(item: FailedAttachment) {
    if (
      options.working.current ||
      uploadsInFlight.current ||
      !failedRef.current.some((failed) => failed.id === item.id)
    )
      return;
    uploadsInFlight.current += 1;
    setUploading(uploadsInFlight.current);
    void uploadOne(item.file, item.id);
  }
  function removeFailedUpload(id: number) {
    if (options.working.current || uploadsInFlight.current) return;
    updateFailed((items) => items.filter((item) => item.id !== id));
    options.setError("");
  }
  return {
    uploading,
    failedUploads,
    pending: () => uploadsInFlight.current,
    failedCount: () => failedRef.current.length,
    upload,
    retryUpload,
    removeFailedUpload,
  };
}
