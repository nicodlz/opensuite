import type { CSSProperties } from "react";

/** Inline styles with custom properties, such as `{ "--start": 540 }`. */
export type CSSVars = CSSProperties & Record<`--${string}`, string | number>;

/** Types an inline style that sets custom properties. */
export const vars = (style: CSSVars): CSSVars => style;
