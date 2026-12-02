// MathML elements for typeset formulas (fractions, roots, subscripts). Browsers draw them natively;
// this only tells TypeScript the tags exist.
import "react";

type MathTag = React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      math: MathTag; mfrac: MathTag; mi: MathTag; mn: MathTag; mo: MathTag; mrow: MathTag;
      msqrt: MathTag; msub: MathTag; msup: MathTag; mtext: MathTag;
    }
  }
}
