"""Fixtures for the COGO tests (src/lib/cogo), computed with PROJ and GeographicLib through pyproj.

These are not published worked examples: they come from an independent implementation (PROJ's C
library and GeographicLib's C port, not proj4js and geographiclib-geodesic used by the app), used
because no published example was to hand.

    python3 -m venv .venv && .venv/bin/pip install pyproj
    .venv/bin/python scripts/cogo-fixtures.py > src/lib/cogo/fixtures.json

Contents:
- lines: pairs of points in several projections, with the exact grid and ellipsoidal values, the
  convergence and point scale factors, and t - T and the line scale factor taken from the exact
  geodesic (t - T = grid bearing of the chord - (geodetic azimuth - convergence)).
- traverse: the sample link traverse in New Brunswick (made-up stations), its observations, and its
  misclosure and adjusted coordinates computed here on the ellipsoid.
"""
import json
import math

import pyproj
from pyproj import Geod, Proj

G = Geod(ellps="GRS80")
A, RF = 6378137.0, 298.257222101
F = 1 / RF
E2 = F * (2 - F)
RAD = math.pi / 180

GRS80 = "+ellps=GRS80 +units=m +no_defs"
PROJ = {
    "utm19n": f"+proj=utm +zone=19 {GRS80}",
    "utm11n": f"+proj=utm +zone=11 {GRS80}",
    "mtm8": f"+proj=tmerc +lat_0=0 +lon_0=-73.5 +k=0.9999 +x_0=304800 +y_0=0 {GRS80}",
    "ab-10tm-forest": f"+proj=tmerc +lat_0=0 +lon_0=-115 +k=0.9992 +x_0=500000 +y_0=0 {GRS80}",
    "qc-lambert": f"+proj=lcc +lat_0=44 +lon_0=-68.5 +lat_1=60 +lat_2=46 +x_0=0 +y_0=0 {GRS80}",
    "nb-stereo": f"+proj=sterea +lat_0=46.5 +lon_0=-66.5 +k=0.999912 +x_0=2500000 +y_0=7500000 {GRS80}",
    "pei-stereo": f"+proj=sterea +lat_0=47.25 +lon_0=-63 +k=0.999912 +x_0=400000 +y_0=800000 {GRS80}",
}


def norm(d):
    return d % 360


def radii(lat):
    w = 1 - E2 * math.sin(lat * RAD) ** 2
    return A * (1 - E2) / w**1.5, A / math.sqrt(w)


def r_alpha(lat, az):
    M, N = radii(lat)
    s, c = math.sin(az * RAD), math.cos(az * RAD)
    return M * N / (M * s * s + N * c * c)


def line(name, crs, lon1, lat1, az, dist, note):
    p = Proj(PROJ[crs])
    lon2, lat2, _ = G.fwd(lon1, lat1, az, dist)
    e1, n1 = p(lon1, lat1)
    e2, n2 = p(lon2, lat2)
    az1, az2, s = G.inv(lon1, lat1, lon2, lat2)
    f1 = p.get_factors(lon1, lat1)
    f2 = p.get_factors(lon2, lat2)
    em, nm = (e1 + e2) / 2, (n1 + n2) / 2
    lonm, latm = p(em, nm, inverse=True)
    fm = p.get_factors(lonm, latm)
    grid = math.hypot(e2 - e1, n2 - n1)
    t = norm(math.degrees(math.atan2(e2 - e1, n2 - n1)))
    T = norm(az1 - f1.meridian_convergence)
    tT = ((t - T + 180) % 360 - 180) * 3600
    return {
        "name": name, "crs": crs, "note": note,
        "p1": {"lon": lon1, "lat": lat1, "e": e1, "n": n1, "k": f1.meridional_scale, "gamma": f1.meridian_convergence},
        "p2": {"lon": lon2, "lat": lat2, "e": e2, "n": n2, "k": f2.meridional_scale, "gamma": f2.meridian_convergence},
        "km": fm.meridional_scale,
        "ellipsoidal": s, "azimuth": norm(az1), "backAzimuth": norm(az2 + 180),
        "grid": grid, "bearing": t,
        "tMinusTsec": tT,
        "lineScale": grid / s,
    }


LINES = [
    line("UTM 19N, 2.9° west of the central meridian", "utm19n", -71.9, 46.2, 30, 10000, "convergence negative (west of CM)"),
    line("UTM 19N, 2.9° east of the central meridian", "utm19n", -66.1, 46.2, 30, 10000, "convergence positive (east of CM)"),
    line("UTM 19N, north-south line 2.9° east", "utm19n", -66.1, 46.2, 0, 10000, "largest t - T for this offset"),
    line("UTM 11N, short line near the central meridian", "utm11n", -117.02, 50.5, 123, 800, "under 1 km: midpoint scale factor"),
    line("MTM 8, east-west line", "mtm8", -74.9, 45.5, 90, 5000, "MTM, 1.4° west of CM"),
    line("Alberta 10-TM, 5° off the central meridian", "ab-10tm-forest", -110.1, 53.0, 200, 8000, "wide TM zone"),
    line("Quebec Lambert, north of the upper standard parallel", "qc-lambert", -72.0, 61.2, 75, 12000, "LCC"),
    line("Quebec Lambert, between the standard parallels", "qc-lambert", -65.0, 52.0, 140, 9000, "LCC"),
    line("NB Stereographic, 120 km from the origin", "nb-stereo", -65.1, 45.6, 300, 7000, "double stereographic"),
    line("PEI Stereographic", "pei-stereo", -62.2, 46.4, 15, 3000, "double stereographic"),
]

# ---- Sample link traverse ---------------------------------------------------------------------
# Made-up stations near the NB Stereographic origin, where k is about 0.99991: ground distances
# read as grid distances then make a misclosure of about 0.3 m.

NB = Proj(PROJ["nb-stereo"])
truth = {}
truth["A"] = (-66.42, 46.45)
heights = {"A": 96.2, "B": 101.5, "T1": 104.8, "T2": 112.3, "T3": 108.6, "C": 99.4, "D": 94.0}


def place(name, frm, az, dist):
    lon, lat, _ = G.fwd(*truth[frm], az, dist)
    truth[name] = (lon, lat)


place("B", "A", 200, 600)
place("T1", "A", 75, 820)
place("T2", "T1", 110, 760)
place("T3", "T2", 60, 900)
place("C", "T3", 95, 700)
place("D", "C", 20, 650)

NEW_H = 105.0  # height the sample uses for new points
route = ["A", "T1", "T2", "T3", "C"]
known = {k: tuple(round(v, 3) for v in NB(*truth[k])) for k in ("A", "B", "C", "D")}
ANGLE_NOISE = [2, -1, 3, -2, 1]  # arcseconds, one per angle
DIST_NOISE = [0.004, -0.003, 0.002, 0.003]


def ground_from_truth(a, b):
    """A horizontal ground distance as a total station would give it (truth heights)."""
    az, _, s = G.inv(*truth[a], *truth[b])
    latm = (truth[a][1] + truth[b][1]) / 2
    R = r_alpha(latm, az)
    hm = (heights[a] + heights[b]) / 2
    return s * (R + hm) / R


def dms_packed(deg):
    """Degrees to DDD.MMSS text, rounded to 1 second."""
    s = round(deg * 3600)
    d, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{d}.{m:02d}{sec:02d}"


def angle_right(st, bs, fs):
    az_b = G.inv(*truth[st], *truth[bs])[0]
    az_f = G.inv(*truth[st], *truth[fs])[0]
    return norm(az_f - az_b)


obs_angles = []
seq = [("A", "B", "T1"), ("T1", "A", "T2"), ("T2", "T1", "T3"), ("T3", "T2", "C"), ("C", "T3", "D")]
for (st, bs, fs), noise in zip(seq, ANGLE_NOISE):
    obs_angles.append(dms_packed(angle_right(st, bs, fs) + noise / 3600))
obs_dist = [f"{ground_from_truth(a, b) + n:.3f}" for (a, b), n in zip(zip(route, route[1:]), DIST_NOISE)]


def from_packed(t):
    d, f = t.split(".")
    return int(d) + int(f[:2]) / 60 + int(f[2:4]) / 3600


def compute(angles):
    """Ellipsoid route: carry geodetic azimuths, reduce ground to ellipsoid, GeographicLib direct."""
    ll = {k: NB(*known[k], inverse=True) for k in known}
    h = {"A": heights["A"], "B": heights["B"], "C": heights["C"], "D": heights["D"]}
    pos = [ll["A"]]
    hs = [h["A"]]
    back = ll["B"]
    for i, d in enumerate(obs_dist):
        cur = pos[-1]
        az = norm(G.inv(*cur, *back)[0] + angles[i])
        h2 = h["C"] if i == len(obs_dist) - 1 else NEW_H
        hm = (hs[-1] + h2) / 2
        g = float(d)
        end = G.fwd(*cur, az, g)[:2]
        for _ in range(3):
            latm = (cur[1] + end[1]) / 2
            R = r_alpha(latm, az)
            s = g * R / (R + hm)
            end = G.fwd(*cur, az, s)[:2]
        back = cur
        pos.append(end)
        hs.append(h2)
    close_az = norm(G.inv(*pos[-1], *pos[-2])[0] + angles[-1])
    known_az = norm(G.inv(*ll["C"], *ll["D"])[0])
    mis = ((close_az - known_az + 180) % 360 - 180) * 3600
    en = [NB(*p) for p in pos]
    return en, mis


angles = [from_packed(a) for a in obs_angles]
raw_en, raw_mis = compute(angles)
corr = -raw_mis / len(angles) / 3600
bal_en, bal_mis = compute([a + corr for a in angles])


def misclosure(en):
    de, dn = en[-1][0] - known["C"][0], en[-1][1] - known["C"][1]
    return de, dn


def bowditch(en):
    de, dn = misclosure(en)
    lengths = [math.hypot(en[i + 1][0] - en[i][0], en[i + 1][1] - en[i][1]) for i in range(len(en) - 1)]
    total = sum(lengths)
    out = [en[0]]
    run = 0
    for i, L in enumerate(lengths):
        run += L
        out.append((en[i + 1][0] - de * run / total, en[i + 1][1] - dn * run / total))
    return out, total


adj, perim_grid = bowditch(bal_en)
raw_de, raw_dn = misclosure(raw_en)
bal_de, bal_dn = misclosure(bal_en)

traverse = {
    "crs": "nb-stereo",
    "note": "made-up stations; observations from the truth positions with small added errors",
    "newHeight": NEW_H,
    "known": {k: {"e": known[k][0], "n": known[k][1], "h": heights[k]} for k in known},
    "angles": obs_angles,
    "distances": obs_dist,
    "raw": {"angularMisclosureSec": raw_mis, "dE": raw_de, "dN": raw_dn, "stations": [list(p) for p in raw_en]},
    "balanced": {"dE": bal_de, "dN": bal_dn, "stations": [list(p) for p in bal_en], "residualAngularSec": bal_mis},
    "adjusted": [list(p) for p in adj],
    "perimeterGrid": perim_grid,
    "truth": {k: list(NB(*truth[k])) for k in route},
}

print(json.dumps({"generator": f"pyproj {pyproj.__version__}, PROJ {pyproj.proj_version_str}", "lines": LINES, "traverse": traverse}, indent=1))
