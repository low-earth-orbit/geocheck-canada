"use client";

import { useEffect, useRef, useState } from "react";
import { gotoCandidates, pairs, type Candidate } from "@/lib/mapmode/goto";
import type { LonLat } from "@/lib/mapmode/features";

export const GEOLOCATOR = "https://geolocator.api.geo.ca/geolocation/en/locate";

type Place = { title: string; lonLat: LonLat; bbox?: [number, number, number, number] };
type BBox = [number, number, number, number];

type Props = {
  center: LonLat;
  onGo: (lonLat: LonLat, bbox?: BBox) => void;
};

/**
 * One box for coordinates and places. Go reads coordinates here, in the browser. Text goes to NRCan's
 * geolocation service only when the user presses "Search places", which names what will be sent.
 */
export function FindBox({ center, onGo }: Props) {
  const [text, setText] = useState("");
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [state, setState] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const pending = useRef<AbortController | null>(null);
  const close = () => { pending.current?.abort(); setOpen(false); };
  useEffect(() => () => pending.current?.abort(), []);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const go = () => {
    if (!text.trim()) return;
    pending.current?.abort();
    const c = gotoCandidates(text, center);
    setCands(c);
    setPlaces(null);
    setState("");
    setOpen(true);
    if (c[0]) onGo(c[0].lonLat);
  };

  const search = async () => {
    const q = text.trim();
    if (!q) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setState("Searching…");
    setPlaces(null);
    try {
      const res = await fetch(`${GEOLOCATOR}?q=${encodeURIComponent(q)}`, { signal: request.signal });
      if (!res.ok) throw new Error(`Geolocator: HTTP ${res.status}`);
      const list = (await res.json()) as { title: string; bbox?: BBox; geometry: { coordinates: LonLat } }[];
      if (request.signal.aborted) return;
      const found = list.slice(0, 8).map((p) => ({ title: p.title, lonLat: p.geometry.coordinates, bbox: p.bbox }));
      setPlaces(found);
      setState(found.length ? "" : "NRCan found no places by that name.");
      if (found[0]) onGo(found[0].lonLat, found[0].bbox);
    } catch {
      if (request.signal.aborted) return;
      setState("The place search didn't answer. Try again later.");
    }
  };

  const choose = (lonLat: LonLat, bbox?: BBox) => {
    onGo(lonLat, bbox);
    close();
    input.current?.focus();
  };

  const numeric = pairs(text).length > 0;
  const q = text.trim();
  const short = q.length > 28 ? `${q.slice(0, 26)}…` : q;

  return (
    <form
      ref={box}
      className="mm-find"
      role="search"
      onSubmit={(e) => { e.preventDefault(); go(); }}
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); close(); input.current?.focus(); } }}
    >
      <label htmlFor="mm-find">Go to coordinates or a place</label>
      <div className="row">
        <input
          ref={input}
          id="mm-find"
          type="search"
          autoComplete="off"
          aria-describedby="mm-find-note"
          value={text}
          placeholder="681234.5 5091234.1, 45°57′49″N 66°38′35″W, or Fredericton"
          onChange={(e) => { setText(e.target.value); close(); }}
        />
        <button type="submit">Go</button>
      </div>
      <p id="mm-find-note" className="note">
        Coordinates are read here. A place name is sent to NRCan only when you choose <strong>Search places</strong>.
      </p>
      {open && cands && (
        <div className="mm-drop" id="mm-find-drop" role="region" aria-label="Search results">
          {cands.length ? (
            <>
              <p>{cands.length > 1 ? "These numbers fit more than one projection. Nearest to the map first:" : "Read as:"}</p>
              <ul>
                {cands.map((c, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => choose(c.lonLat)}>
                      <span>
                        {c.crs.kind === "geographic" ? "Latitude and longitude" : c.crs.name} ({c.reading}){c.westAssumed ? ", minus sign added for west" : ""}
                      </span>
                      <span className="note">{c.lonLat[1].toFixed(5)}, {c.lonLat[0].toFixed(5)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              {numeric
                ? "Those numbers don't fit any projection in Canada that this site knows."
                : "Those aren't coordinates, so nothing was read here."}
            </p>
          )}
          <div className="mm-drop-foot">
            {cands.length > 0 && <span className="note">Looking for a place name instead?</span>}
            <button type="button" onClick={() => void search()}>
              Search places (sends “{short}” to NRCan)
            </button>
          </div>
          {state && <p role="status">{state}</p>}
          {places && places.length > 0 && (
            <>
              <h3>Places from NRCan</h3>
              <ul>
                {places.map((p, i) => (
                  <li key={i}><button type="button" onClick={() => choose(p.lonLat, p.bbox)}>{p.title}</button></li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </form>
  );
}
