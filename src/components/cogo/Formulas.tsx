// The formulas COGO shows, typeset as MathML (the browser draws them; no library). Kept in one place so the
// steps, the report and the traverse write each the same way. Conventions: one-letter variables are italic
// (the default for <mi>), function names (sin, cos, ln) and Δ upright, subscripts that are words in <mtext>.
import type { ArcToChord } from "@/lib/cogo/reduce";

const THIN = "0.1667em";
/** The invisible "function of" sign, between a function's name and its argument. */
const FN = "\u2061";
const sub = (b: string, s: string) => <msub><mi>{b}</mi>{/^\d+$/.test(s) ? <mn>{s}</mn> : <mi>{s}</mi>}</msub>;
const Ra = () => sub("R", "α");
const hMean = () => <msub><mi>h</mi><mtext>mean</mtext></msub>;
const R2 = () => <msup><mi>R</mi><mn>2</mn></msup>;
const k0sq = () => <msubsup><mi>k</mi><mn>0</mn><mn>2</mn></msubsup>;
/** sin²α, cos²α: the function name upright, a thin space before it, and the invisible "function of" sign after. */
const trig2 = (f: "sin" | "cos") => <><mspace width={THIN} /><msup><mi>{f}</mi><mn>2</mn></msup><mo>{FN}</mo><mi>α</mi></>;
/** Brackets: fixed-size around one line, so they sit tight; `tall` ones stretch to a fraction inside. */
const paren = (c: React.ReactNode, tall = false) => {
  const st = tall ? undefined : "false";
  return <mrow><mo stretchy={st}>(</mo>{c}<mo stretchy={st}>)</mo></mrow>;
};

/** Rα / (Rα + h_mean) */
export const ElevationFactor = () => (
  <math aria-label="R alpha over R alpha plus h mean"><mfrac><Ra /><mrow><Ra /><mo>+</mo>{hMean()}</mrow></mfrac></math>
);

/** Rα = MN / (M sin²α + N cos²α) */
export const RadiusInAzimuth = () => (
  <math aria-label="R alpha equals M N over M sine squared alpha plus N cosine squared alpha">
    <Ra /><mo>=</mo>
    <mfrac>
      <mrow><mi>M</mi><mi>N</mi></mrow>
      <mrow><mi>M</mi>{trig2("sin")}<mo>+</mo><mi>N</mi>{trig2("cos")}</mrow>
    </mfrac>
  </math>
);

/** One variable in running text, italic like the formulas around it. */
export const V = ({ v }: { v: string }) => <math><mi>{v}</mi></math>;
export const RAlpha = () => <math aria-label="R alpha"><Ra /></math>;
export const HMean = () => <math aria-label="h mean">{hMean()}</math>;
export const Alpha = () => <math aria-label="alpha"><mi>α</mi></math>;

/** √(MN) */
export const GaussianRadius = () => <math aria-label="the square root of M N"><msqrt><mi>M</mi><mi>N</mi></msqrt></math>;

/** (k₁ + 4kₘ + k₂) / 6 */
export const SimpsonScale = () => (
  <math aria-label="k 1 plus 4 k m plus k 2, over 6">
    <mfrac><mrow>{sub("k", "1")}<mo>+</mo><mn>4</mn>{sub("k", "m")}<mo>+</mo>{sub("k", "2")}</mrow><mn>6</mn></mfrac>
  </math>
);

/** t − T for each projection family, as reduce.ts computes it. */
export function ArcToChordFormula({ kind }: { kind: ArcToChord["kind"] }) {
  const s = <><mn>2</mn>{sub("x", "1")}<mo>+</mo>{sub("x", "2")}</>;
  if (kind === "tm") {
    return (
      <math aria-label="t minus T equals minus delta N times 2 x 1 plus x 2, over 6 R squared, times 1 minus the square of 2 x 1 plus x 2 over 27 R squared; R squared equals k 0 squared M N">
        <mi>t</mi><mo>−</mo><mi>T</mi><mo>=</mo>
        <mrow>
          <mo>−</mo>
          <mfrac><mrow><mi mathvariant="normal">Δ</mi><mi>N</mi>{paren(s)}</mrow><mrow><mn>6</mn><R2 /></mrow></mfrac>
          {paren(<><mn>1</mn><mo>−</mo><mfrac><msup>{paren(s)}<mn>2</mn></msup><mrow><mn>27</mn><R2 /></mrow></mfrac></>, true)}
        </mrow>
        <mo>,</mo><mspace width="1em" />
        <R2 /><mo>=</mo>{k0sq()}<mi>M</mi><mi>N</mi>
      </math>
    );
  }
  if (kind === "sterea") {
    return (
      <math aria-label="t minus T equals minus, x 1 y 2 minus x 2 y 1, over 4 k 0 squared M N">
        <mi>t</mi><mo>−</mo><mi>T</mi><mo>=</mo>
        <mrow>
          <mo>−</mo>
          <mfrac>
            <mrow>{sub("x", "1")}{sub("y", "2")}<mo>−</mo>{sub("x", "2")}{sub("y", "1")}</mrow>
            <mrow><mn>4</mn>{k0sq()}<mi>M</mi><mi>N</mi></mrow>
          </mfrac>
        </mrow>
      </math>
    );
  }
  return (
    <math aria-label="t minus T equals L times g 1 plus 2 g m, over 6; g equals the derivative of ln k across the line">
      <mi>t</mi><mo>−</mo><mi>T</mi><mo>=</mo>
      <mfrac><mrow><mi>L</mi>{paren(<>{sub("g", "1")}<mo>+</mo><mn>2</mn>{sub("g", "m")}</>)}</mrow><mn>6</mn></mfrac>
      <mo>,</mo><mspace width="1em" />
      <mi>g</mi><mo>=</mo>
      <mfrac><mrow><mi>∂</mi><mspace width={THIN} /><mi>ln</mi><mo>{FN}</mo><mspace width={THIN} /><mi>k</mi></mrow><mrow><mi>∂</mi><mi>n</mi></mrow></mfrac>
    </math>
  );
}

/** K√n, or with the numbers filled in as 10″ × √4, in brackets when `brackets`. The brackets go inside the
 * formula so a closing one sits against the root (see the msqrt rule in globals.css). */
export function AngularTolerance({ k, n, brackets }: { k?: string; n?: number; brackets?: boolean }) {
  const label = k === undefined ? "K times the square root of n" : `${k} seconds times the square root of ${n}`;
  return (
    <math aria-label={label}>
      {brackets && <mo>(</mo>}
      {k === undefined ? (
        <><mi>K</mi><msqrt><mi>n</mi></msqrt></>
      ) : (
        <><mn>{k}</mn><mo lspace="0" rspace="0">″</mo><mo>×</mo><msqrt><mn>{n}</mn></msqrt></>
      )}
      {brackets && <mo>)</mo>}
    </math>
  );
}
