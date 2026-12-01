export type Status = "ok" | "bad" | "meh";
export type Row = [text: string, status: Status, word: string];
export type Example = { n: string; k: string; r: Row[]; v: string };

export const parts = ["Frame", "Version", "Epoch", "Projection", "Height reference"];

export const examples: Example[] = [
  { n: "Complete", k: "NAD83(CSRS) v8, epoch 2010.0, NB Stereographic, CGVD2013 heights", r: [["NAD83(CSRS)", "ok", "Stated"], ["v8", "ok", "Stated"], ["2010.0", "ok", "Stated"], ["NB Stereographic", "ok", "Stated"], ["CGVD2013", "ok", "Stated"]], v: "Fully defined. A standard transformation takes this straight to NATRF2022." },
  { n: "NAD83 / UTM 19N", k: "NAD83 / UTM zone 19N", r: [["NAD83, but Original or CSRS?", "meh", "Unclear"], ["Not given", "bad", "Missing"], ["Not given", "bad", "Missing"], ["UTM 19N", "ok", "Stated"], ["Not given", "bad", "Missing"]], v: "Common and risky. Someone has to guess the version and epoch from the job date and province, then have a person confirm the guess." },
  { n: "WGS84", k: "WGS84", r: [["WGS84, often used loosely", "meh", "Unclear"], ["Not given", "bad", "Missing"], ["Not given", "bad", "Missing"], ["None, just lat/long", "meh", "Unclear"], ["Not given", "bad", "Missing"]], v: 'In survey files, "WGS84" often just means "from GNSS". The data may really be NAD83(CSRS) or ITRF, which differ by 1 to 2 m. Check it against known control.' },
  { n: "ATS77", k: "ATS77, NB Stereographic", r: [["ATS77, older Maritimes datum", "ok", "Stated"], ["Not used", "meh", "Not needed"], ["Not used", "meh", "Not needed"], ["NB Stereographic", "ok", "Stated"], ["Not given", "bad", "Missing"]], v: "An older datum. It goes to NAD83(CSRS) first with a grid-shift file (NTv2), then on to NATRF2022. Accuracy depends on the grid." },
  { n: "Assumed grid", k: "Assumed: N 5000.000, E 1000.000", r: [["None, local grid", "bad", "Missing"], ["Not used", "meh", "Not needed"], ["Not used", "meh", "Not needed"], ["None", "bad", "Missing"], ["Assumed", "bad", "Missing"]], v: "No formula can convert this. It needs ties to control points with known coordinates, or a resurvey." },
];
