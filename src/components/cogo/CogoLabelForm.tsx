"use client";

import { useState, type ReactNode } from "react";
import { ANGLE_FORMATS, type AngleFormat } from "@/lib/cogo/angles";
import { DIR_KINDS, DIST_KINDS, HEIGHT_TYPES, isAngleKind, type CogoLabel, type DirKind, type DistKind, type HeightType } from "@/lib/cogo/job";
import { UNIT_TEXT, type CoordUnit, type DistUnit } from "@/lib/cogo/units";
import { FRAMES } from "@/lib/checker/label";
import { CRS_LIST, getCrs } from "@/lib/geo/crs";

type Key = "projection" | "frame" | "coordUnits" | "distances" | "directions" | "heights" | "newHeight";
const PROJ_GROUPS = ["UTM", "MTM", "Provincial"] as const;

const dirText = (k: DirKind) => DIR_KINDS.find((d) => d.id === k)!.text.replace(/ \(.*\)$/, "");
const fmtText = (f: AngleFormat) => ANGLE_FORMATS.find((a) => a.id === f)!.text;
export const heightText = (h: HeightType) => HEIGHT_TYPES.find((x) => x.id === h)!.text;

type Props = {
  label: CogoLabel;
  onChange: (patch: Partial<CogoLabel>) => void;
  /** What the height for new points works out to, or why it can't. */
  newHeight?: { text: string; error?: string };
  /** Why ground work is blocked, when it is and the job needs it. */
  groundNeeded?: string;
  /** Whether anything has been typed for the label to apply to. Until then a missing part is a quiet hint, not an error. */
  urgent?: boolean;
};

/** The label as text with Change links: what the coordinates and observations are. */
export function CogoLabelForm({ label, onChange, newHeight, groundNeeded, urgent = true }: Props) {
  const [editing, setEditing] = useState<Key | null>(null);
  const [draft, setDraft] = useState<Partial<CogoLabel>>({});
  const open = (k: Key) => { setEditing(editing === k ? null : k); setDraft({}); };
  const done = () => { onChange(draft); setEditing(null); };
  const d = { ...label, ...draft };

  const row = (key: Key, name: string, value: ReactNode, note?: ReactNode) => (
    <tr>
      <th scope="row">{name}</th>
      <td>
        {value}
        {note && <span className="src">{note}</span>}
      </td>
      <td>
        <button className="link" aria-expanded={editing === key} aria-label={`Change ${name.toLowerCase()}`} onClick={() => open(key)}>Change</button>
      </td>
    </tr>
  );
  const edit = (key: Key, control: ReactNode, note?: string) =>
    editing === key && (
      <tr className="lf-edit">
        <td colSpan={3}>
          {control}
          {note && <p className="note">{note}</p>}
          <div className="btns">
            <button className="primary" onClick={done}>Done</button>
            <button onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </td>
      </tr>
    );
  const radios = <T extends string>(legend: string, name: string, list: { id: T; text: string; disabled?: boolean }[], value: T, set: (v: T) => void) => (
    <fieldset>
      <legend>{legend}</legend>
      {list.map((o) => (
        <label key={o.id} className="choice">
          <input type="radio" name={name} checked={value === o.id} disabled={o.disabled} onChange={() => set(o.id)} />
          <span>{o.text}</span>
        </label>
      ))}
    </fieldset>
  );

  const crs = getCrs(label.projection);
  const needed = (t: string) => <span className={urgent ? "needed" : "needed-later"}>{t}</span>;
  const angleKind = isAngleKind(d.dirKind);

  return (
    <div className="labelform">
      <p className="note">
        Set the projection, units and observation types for this job. Use a leg’s Actions menu to override its direction or distance type.
      </p>
      <table className="lf-table cogo-lf">
        <tbody>
          {row("projection", "Projection", label.projection === "local" ? "Local grid (no projection)" : crs ? crs.name : needed("Not given (needed for ground work)"))}
          {edit(
            "projection",
            <>
              <label htmlFor="cl-projection">Projection</label>
              <select id="cl-projection" value={d.projection} onChange={(e) => setDraft({ ...draft, projection: e.target.value })}>
                <option value="">Not given</option>
                <option value="local">Local grid (no projection)</option>
                {PROJ_GROUPS.map((g) => (
                  <optgroup key={g} label={g}>
                    {CRS_LIST.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </>,
            "On a local grid only grid bearings, grid distances and angles can be used.",
          )}
          {row("frame", "Frame", `${label.frame || "Not given"}${label.epoch ? `, epoch ${label.epoch}` : ""}`, "Written to the CSV; the computation is the same on GRS80 for every NAD83 frame.")}
          {edit(
            "frame",
            <div className="pair">
              <div>
                <label htmlFor="cl-frame">Frame</label>
                <select id="cl-frame" value={d.frame} onChange={(e) => setDraft({ ...draft, frame: e.target.value })}>
                  <option value="">Not given</option>
                  {FRAMES.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="cl-epoch">Epoch</label>
                <input id="cl-epoch" type="text" placeholder="e.g. 2010.0" value={d.epoch} onChange={(e) => setDraft({ ...draft, epoch: e.target.value })} />
              </div>
            </div>,
          )}
          {row("coordUnits", "Coordinates", `Easting and northing in ${UNIT_TEXT[label.coordUnits]}`)}
          {edit("coordUnits", radios<CoordUnit>("Coordinate units", "cl-cu", (["m", "ft", "usft"] as const).map((u) => ({ id: u, text: UNIT_TEXT[u] })), d.coordUnits, (v) => setDraft({ ...draft, coordUnits: v })), "Heights use the same unit.")}
          {row("distances", "Distances", `${DIST_KINDS.find((k) => k.id === label.distKind)!.text}, ${UNIT_TEXT[label.distUnits]}`, label.distKind === "ground" && groundNeeded ? needed(groundNeeded) : undefined)}
          {edit(
            "distances",
            <div className="cl-two">
              {radios<DistKind>("Kind", "cl-dk", DIST_KINDS, d.distKind, (v) => setDraft({ ...draft, distKind: v }))}
              {radios<DistUnit>("Unit", "cl-du", (["m", "ft", "usft", "ch"] as const).map((u) => ({ id: u, text: UNIT_TEXT[u] })), d.distUnits, (v) => setDraft({ ...draft, distUnits: v }))}
            </div>,
            "Ground horizontal: measured at the ground, reduced with the elevation factor and the line scale factor. Grid: already on the projection.",
          )}
          {row("directions", "Directions", `${dirText(label.dirKind)}, ${fmtText(label.angleFormat)}`, ANGLE_FORMATS.find((a) => a.id === label.angleFormat)!.example)}
          {edit(
            "directions",
            <div className="cl-two">
              {radios<DirKind>("Kind", "cl-dir", DIR_KINDS, d.dirKind, (v) => setDraft({ ...draft, dirKind: v, angleFormat: isAngleKind(v) && d.angleFormat === "quadrant" ? "dddmmss" : d.angleFormat }))}
              {radios<AngleFormat>(
                "Format",
                "cl-af",
                ANGLE_FORMATS.map((a) => ({ id: a.id, text: `${a.text}: ${a.example}`, disabled: a.id === "quadrant" && angleKind })),
                d.angleFormat,
                (v) => setDraft({ ...draft, angleFormat: v }),
              )}
            </div>,
            "True azimuths from GNSS are geodetic already. An astronomic azimuth differs by the Laplace correction (about η·tan φ), which can be tens of seconds in the Cordillera; it is taken as geodetic here.",
          )}
          {row("heights", "Heights", label.heights ? heightText(label.heights) : needed("Not given (needed for ground work)"), label.heights === "CGVD2013" ? "Turned into ellipsoidal h = H + N with the CGG2013a geoid." : undefined)}
          {edit("heights", radios<HeightType>("Height type", "cl-h", HEIGHT_TYPES, d.heights, (v) => setDraft({ ...draft, heights: v })), "Ground work needs ellipsoidal heights h. Ignoring the geoid (N) would cost up to about 8 ppm in Canada.")}
          {row("newHeight", "New points' height", label.newHeight ? `${label.newHeight} (${label.heights ? heightText(label.heights) : "type not given"})` : "The start point's height", newHeight?.error ? <span className="needed">{newHeight.error}</span> : "Used to reduce ground distances to and from computed points.")}
          {edit(
            "newHeight",
            <>
              <label htmlFor="cl-newh">Height for new points (blank: the start point&apos;s)</label>
              <input id="cl-newh" type="text" inputMode="decimal" value={d.newHeight} onChange={(e) => setDraft({ ...draft, newHeight: e.target.value })} />
            </>,
            "10 m of height is about 1.6 ppm, 1.6 mm per kilometre.",
          )}
        </tbody>
      </table>
    </div>
  );
}
