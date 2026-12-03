/**
 * The GeoCheck Canada mark: a survey point (circle and centre dot) with a maple leaf as its north mark.
 * Ring and point take the text colour (the header sets it to the accent blue); the leaf stays red. The leaf is the
 * national flag's, stem and all; the ring is cut around the leaf only, so the thin stem stands clear of it.
 * Drawn on the same 48 × 48 grid as scripts/make-brand.mjs, which makes the favicon and share images.
 */
const LEAF =
  "M4845 3567a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98z";
/** The same leaf with the flag's stem. */
const LEAF_STEM =
  "M4890 4430l-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z";
const LEAF_AT = "translate(24 13) scale(0.004715) translate(-4800 -2415)";

export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg className="logo-mark" aria-hidden="true" width={size} height={size} viewBox="0 0 48 48">
      <mask id="logo-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
        <rect width="48" height="48" fill="#fff" />
        <path transform={LEAF_AT} d={LEAF} fill="#000" stroke="#000" strokeWidth="800" strokeLinejoin="round" />
      </mask>
      <g mask="url(#logo-cut)">
        <circle cx="24" cy="27.6" r="16" fill="none" stroke="currentColor" strokeWidth="3.6" />
        <circle cx="24" cy="27.6" r="4.2" fill="currentColor" />
      </g>
      <path className="logo-leaf" transform={LEAF_AT} d={LEAF_STEM} />
    </svg>
  );
}
