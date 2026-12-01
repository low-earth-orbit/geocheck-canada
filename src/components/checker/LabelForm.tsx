"use client";

import { useState, type ReactNode } from "react";
import { CRS_LIST, getCrs } from "@/lib/geo/crs";
import { FRAMES, HEIGHT_REFS, LABEL_NAMES, requiredParts, UNITS } from "@/lib/checker/label";
import { heightColumn } from "@/lib/checker/columns";
import type { ColumnGuess, Label, LabelField, LabelKey } from "@/lib/checker/types";

// Name the foot: international and US survey feet differ by 2 parts per million.
const UNIT_TEXT: Record<string, string> = { m: "m", ft: "International ft (0.3048 m)", "US survey ft": "US survey ft (1200/3937 m)", degrees: "degrees" };
const HEIGHT_TEXT: Record<string, string> = { ellipsoidal: "Ellipsoidal (h)", CGVD2013: "CGVD2013 (orthometric H)", CGVD28: "CGVD28 (orthometric H)" };
const PROJ_GROUPS = ["Geographic", "UTM", "MTM", "Provincial"] as const;
const PLACEHOLDER: Partial<Record<LabelKey, string>> = { version: "e.g. v8 or 2020", epoch: "e.g. 2010.0" };
const UNSPECIFIED = "NAD83 (unspecified)";

/** Which questions to ask, decided when the file is read so that answering one doesn't make it vanish. */
export type Asked = { frame: boolean; heightRef: boolean; frameWhere?: string };

/** "The file name", "Comment line 1"…: where the bare "NAD83" was read. */
function whereFrom(evidence?: string): string {
  const w = evidence?.split(":")[0].trim();
  if (!w || w.startsWith("EPSG")) return "The file";
  return w.startsWith("comment") ? w.charAt(0).toUpperCase() + w.slice(1) : `The ${w}`;
}

export function questionsFor(label: Label, columns: ColumnGuess[]): Asked {
  const hc = heightColumn(columns);
  return {
    frame: label.frame.value === UNSPECIFIED,
    frameWhere: whereFrom(label.frame.evidence),
    heightRef: hc !== undefined && columns[hc].kind === "height-unknown" && label.heightRef.source === "missing",
  };
}

const given = (f: LabelField) => f.source !== "missing" && !!f.value;

function shown(k: LabelKey, v: string | undefined): string {
  if (!v) return "";
  if (k === "projection") return getCrs(v)?.name ?? v;
  if (k === "units") return UNIT_TEXT[v] ?? v;
  if (k === "heightRef") return HEIGHT_TEXT[v] ?? v;
  return v;
}

/** Where a value came from, in words. */
function from(f: LabelField, question?: number): string {
  if (f.source === "user") return question ? `You set it (question ${question})` : "You set it";
  if (!f.evidence) return f.source === "guessed" ? "Guessed" : "";
  const ev = f.evidence.charAt(0).toUpperCase() + f.evidence.slice(1);
  return f.source === "guessed" ? `Guessed: ${f.evidence}` : ev;
}

type Props = {
  label: Label;
  columns: ColumnGuess[];
  asked: Asked;
  columnName: (i: number) => string;
  onChange: (k: LabelKey, v: string) => void;
};

type Editing = "frame" | "projection" | "units" | "heightRef" | "versionEpoch" | null;

export function LabelForm({ label, columns, asked, columnName, onChange }: Props) {
  const required = new Set(requiredParts(label, columns));
  const [editing, setEditing] = useState<Editing>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const open = (e: Exclude<Editing, null>) => {
    setEditing(editing === e ? null : e);
    setDraft(e === "versionEpoch" ? { version: label.version.value ?? "", epoch: label.epoch.value ?? "" } : { [e]: label[e].value ?? "" });
  };
  const done = () => {
    for (const [k, v] of Object.entries(draft)) if ((label[k as LabelKey].value ?? "") !== v) onChange(k as LabelKey, v.trim());
    setEditing(null);
  };
  const cancel = () => setEditing(null);

  const frame = label.frame.value;
  const csrs = frame === "NAD83(CSRS)";
  const hc = heightColumn(columns);
  const frameOpen = asked.frame && (!frame || frame === UNSPECIFIED);
  const heightOpen = asked.heightRef && !given(label.heightRef);
  const openCount = +frameOpen + +heightOpen;
  const qFrame = asked.frame ? 1 : undefined;
  const qHeight = asked.heightRef ? (asked.frame ? 2 : 1) : undefined;
  const versionInQuestion = asked.frame && csrs;
  const needsVE = required.has("version") || required.has("epoch");
  const hasHeights = hc !== undefined || given(label.heightRef);

  const editRow = (key: Exclude<Editing, null>, control: ReactNode, note?: string) =>
    editing === key && (
      <tr className="lf-edit">
        <td colSpan={3}>
          {control}
          {note && <p className="note">{note}</p>}
          <div className="btns">
            <button className="primary" onClick={done}>Done</button>
            <button onClick={cancel}>Cancel</button>
          </div>
        </td>
      </tr>
    );

  const selectFor = (key: "frame" | "projection" | "heightRef") => (
    <>
      <label htmlFor={`lf-${key}`}>{LABEL_NAMES[key]}</label>
      <select id={`lf-${key}`} value={draft[key] ?? ""} onChange={(e) => setDraft({ [key]: e.target.value })}>
        <option value="">Not given</option>
        {key === "frame" && FRAMES.map((f) => <option key={f} value={f}>{f}</option>)}
        {key === "heightRef" && HEIGHT_REFS.map((h) => <option key={h} value={h}>{HEIGHT_TEXT[h]}</option>)}
        {key === "projection" &&
          PROJ_GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {CRS_LIST.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </optgroup>
          ))}
      </select>
    </>
  );

  const row = (key: Exclude<Editing, null>, name: string, value: ReactNode, src: string, action = "Change") => (
    <tr>
      <th scope="row">{name}</th>
      <td>
        {value}
        {src && <span className="src">{src}</span>}
      </td>
      <td>
        <button className="link" aria-expanded={editing === key} aria-label={`${action} ${name.toLowerCase()}`} onClick={() => open(key)}>
          {action}
        </button>
      </td>
    </tr>
  );

  const valueOr = (k: LabelKey) =>
    given(label[k]) ? shown(k, label[k].value) : <span className={required.has(k) ? "needed" : "missing"}>{required.has(k) ? "Not given (needed)" : "Not given"}</span>;

  const versionEpochFields = (commit: boolean) => (
    <div className="pair">
      {(["version", "epoch"] as const).map((k) => (
        <div key={k}>
          <label htmlFor={`lf-${k}${commit ? "-q" : ""}`}>{LABEL_NAMES[k]}</label>
          <input
            id={`lf-${k}${commit ? "-q" : ""}`}
            type="text"
            placeholder={PLACEHOLDER[k]}
            value={commit ? (label[k].value ?? "") : (draft[k] ?? "")}
            onChange={(e) => (commit ? onChange(k, e.target.value.trim()) : setDraft({ ...draft, [k]: e.target.value }))}
          />
        </div>
      ))}
    </div>
  );

  return (
    <div className="labelform">
      <p className="note">
        What the coordinates are. Most of it was read from the file.
        {openCount > 0 && <> <strong className="lf-count">{openCount === 1 ? "1 question needs" : `${openCount} questions need`} your answer.</strong></>}
      </p>

      {asked.frame && (
        <fieldset>
          <legend>{qFrame}. Which NAD83?</legend>
          <p className="note">{asked.frameWhere ?? "The file"} says &quot;NAD83&quot; without saying which. The two can differ by decimetres or more.</p>
          <label className="choice">
            <input type="radio" name="q-frame" checked={csrs} onChange={() => onChange("frame", "NAD83(CSRS)")} />
            <span>NAD83(CSRS) <small>(most GNSS work since the late 1990s)</small></span>
          </label>
          {csrs && (
            <div className="lf-follow">
              {versionEpochFields(true)}
              <p className="note">
                Both are on the GNSS processing report. Leave them blank if you don&apos;t have it: the label will show them as not given.
              </p>
            </div>
          )}
          <label className="choice">
            <input type="radio" name="q-frame" checked={frame === "NAD83 (original)"} onChange={() => onChange("frame", "NAD83 (original)")} />
            <span>NAD83 (original, 1986)</span>
          </label>
          <label className="choice">
            <input type="radio" name="q-frame" checked={frame === UNSPECIFIED} onChange={() => onChange("frame", UNSPECIFIED)} />
            <span>Not sure, leave it unspecified</span>
          </label>
        </fieldset>
      )}

      {asked.heightRef && hc !== undefined && (
        <fieldset>
          <legend>{qHeight}. What kind of heights are in {columnName(columns[hc].index)}?</legend>
          <p className="note">Nothing in the file says. In Canada the two kinds can differ by tens of metres.</p>
          {(
            [
              ["ellipsoidal", <>Ellipsoidal (h) <small>(straight from GNSS)</small></>],
              ["CGVD2013", <>CGVD2013 <small>(orthometric H)</small></>],
              ["CGVD28", <>CGVD28 <small>(orthometric H)</small></>],
              ["", <>Not sure, leave it unspecified</>],
            ] as const
          ).map(([v, text]) => (
            <label key={v} className="choice">
              <input type="radio" name="q-height" checked={(label.heightRef.value ?? "") === v && (v !== "" || !given(label.heightRef))} onChange={() => onChange("heightRef", v)} />
              <span>{text}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div>
        <h3>Read from the file</h3>
        <table className="lf-table">
          <tbody>
            {row("frame", "Frame", valueOr("frame"), from(label.frame, qFrame && label.frame.source === "user" ? qFrame : undefined), given(label.frame) ? "Change" : "Add")}
            {editRow("frame", selectFor("frame"), "Every frame the checker knows." + (asked.frame ? " Question 1 covers the usual choice." : ""))}
            {row("projection", "Projection", valueOr("projection"), from(label.projection), given(label.projection) ? "Change" : "Add")}
            {editRow("projection", selectFor("projection"), "The map redraws when you choose Done.")}
            {row("units", "Units", valueOr("units"), from(label.units), given(label.units) ? "Change" : "Add")}
            {editRow(
              "units",
              <fieldset>
                <legend>Units</legend>
                {[...UNITS, "degrees"].map((u) => (
                  <label key={u} className="choice">
                    <input type="radio" name="lf-units" checked={draft.units === u} onChange={() => setDraft({ units: u })} />
                    {UNIT_TEXT[u]}
                  </label>
                ))}
              </fieldset>,
              "The two feet differ by 2 parts per million, about 10 m on a 5,000,000 m northing.",
            )}
            {!versionInQuestion && (needsVE || given(label.version) || given(label.epoch)) && (
              <>
                {row(
                  "versionEpoch",
                  "Version, epoch",
                  given(label.version) || given(label.epoch)
                    ? [label.version.value, label.epoch.value].filter(Boolean).join(", ")
                    : <span className={needsVE ? "needed" : "missing"}>{needsVE ? "Not given (needed for this frame)" : "Not given"}</span>,
                  given(label.version) ? from(label.version) : given(label.epoch) ? from(label.epoch) : "",
                  given(label.version) || given(label.epoch) ? "Change" : "Add",
                )}
                {editRow("versionEpoch", versionEpochFields(false))}
              </>
            )}
            {hasHeights && (
              <>
                {asked.heightRef && !given(label.heightRef) ? (
                  <tr>
                    <th scope="row">Heights</th>
                    <td className="missing">Not given yet (question {qHeight})</td>
                    <td />
                  </tr>
                ) : (
                  row("heightRef", "Heights", valueOr("heightRef"), from(label.heightRef, qHeight && label.heightRef.source === "user" ? qHeight : undefined), given(label.heightRef) ? "Change" : "Add")
                )}
                {editRow("heightRef", selectFor("heightRef"))}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
