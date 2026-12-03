export type Dataset = {
  delimiter: string;
  headers: string[] | null;
  rows: string[][];
  /** Original records, with quoting and internal line endings intact. */
  rawRows: string[];
  comments: string[];
  commentLines: number[];
  /** 1-based line number in the original text for each row. */
  lines: number[];
};

export type ColumnKind =
  | "id" | "code" | "lat" | "lon" | "northing" | "easting"
  | "height-ellipsoidal" | "height-orthometric" | "height-unknown" | "unknown";

export type ColumnGuess = { index: number; kind: ColumnKind; confidence: number; evidence: string };

export type FieldSource = "file" | "guessed" | "user" | "missing";
export type LabelField = { value?: string; source: FieldSource; evidence?: string };

export type LabelKey = "frame" | "version" | "epoch" | "projection" | "heightRef" | "units";
export type Label = Record<LabelKey, LabelField>;

export type Severity = "error" | "warning" | "info";

export type Finding = {
  rule: string;
  severity: Severity;
  message: string;
  column?: number;
  rows?: number[];
  suggestion?: string;
  likelyFix?: { rows: number[]; lonLat: [number, number][] };
  /** A one-click fix: label changes and/or swapping two coordinate columns. */
  apply?: { text: string; label?: Partial<Record<LabelKey, string>>; swap?: "ne" | "latlon" };
  learn?: string;
};

/** One data row turned into a position, when it can be. */
export type Point = {
  row: number; // index into dataset.rows
  id?: string;
  code?: string;
  x?: number; // easting or longitude as given (after unit conversion)
  y?: number; // northing or latitude as given
  h?: number; // first height column, converted to metres
  lonLat?: [number, number]; // undefined when not plottable
};

export type CheckInput = {
  dataset: Dataset;
  columns: ColumnGuess[];
  label: Label;
  points: Point[];
  /** CGG2013a grid, once loaded. R13 waits for it. */
  geoid?: import("@/lib/geo/geoid").GeoidGrid;
};
