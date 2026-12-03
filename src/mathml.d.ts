// MathML elements for typeset formulas (fractions, roots, subscripts). Browsers draw them natively;
// this only tells TypeScript the tags exist.
import "react";

type MathTag = React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
  /** "normal" keeps a one-letter <mi> upright, as for Δ. */
  mathvariant?: "normal";
  /** <mo> only: "false" keeps a bracket at the text's size. */
  stretchy?: "true" | "false";
  /** <mspace> only. */
  width?: string;
  /** <math> only: "block" for a formula on its own line. */
  display?: "block" | "inline";
};

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      math: MathTag; mfrac: MathTag; mi: MathTag; mn: MathTag; mo: MathTag; mrow: MathTag;
      msqrt: MathTag; mspace: MathTag; msub: MathTag; msubsup: MathTag; msup: MathTag; mtext: MathTag;
    }
  }
}
