import {
  DOMParser,
  DOMSerializer,
  Schema,
  type MarkSpec,
} from "prosemirror-model";
import { schema as basicSchema } from "prosemirror-schema-basic";
import { addListNodes } from "prosemirror-schema-list";
import { tableNodes } from "prosemirror-tables";
import { sanitizeComposerHtml } from "./composer-body.ts";

const nodes = addListNodes(basicSchema.spec.nodes, "paragraph block*", "block")
  .remove("image")
  .append(
    tableNodes({
      tableGroup: "block",
      cellContent: "block+",
      cellAttributes: {},
    }),
  );
const strike: MarkSpec = {
  parseDOM: [{ tag: "s" }, { tag: "del" }],
  toDOM: () => ["s", 0],
};
export const composerSchema = new Schema({
  nodes,
  marks: basicSchema.spec.marks.addToEnd("strike", strike),
});

export function parseComposerHtml(html: string) {
  const element = document.createElement("div");
  element.innerHTML = sanitizeComposerHtml(html);
  return DOMParser.fromSchema(composerSchema).parse(element);
}

export function serializeComposerDoc(
  doc: ReturnType<typeof parseComposerHtml>,
) {
  const element = document.createElement("div");
  element.append(
    DOMSerializer.fromSchema(composerSchema).serializeFragment(doc.content),
  );
  return sanitizeComposerHtml(element.innerHTML);
}

/** Require explicit conversion unless both sanitization and schema round-trip are lossless. */
export function needsConversion(html: string): boolean {
  if (!html) return false;
  const template = document.createElement("template");
  template.innerHTML = html;
  const safe = sanitizeComposerHtml(html);
  if (template.innerHTML !== safe) return true;
  return safe !== serializeComposerDoc(parseComposerHtml(safe));
}
