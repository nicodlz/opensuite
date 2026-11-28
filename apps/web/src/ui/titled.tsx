import type { ReactNode } from "react";
import { useDocumentTitle } from "./document-title.ts";

/** Browser tab title for routes that have no application shell. */
export function Titled({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  useDocumentTitle(`${title} · Esuno`);
  return children;
}
