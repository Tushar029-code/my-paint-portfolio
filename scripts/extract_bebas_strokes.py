"""
Extracts 1-pixel centre-line painting strokes and exact glyph SVG outlines
for Bebas Neue (A-Z, 0-9, .) at 1000px / 1000 font units.

Pipeline per glyph:
  1. Parse Bebas Neue .woff (head, hhea, OS/2, cmap, hmtx, loca, glyf).
  2. Flatten TrueType quadratic Bezier contours and rasterize at 1000px.
  3. Thin binary bitmap to a 1-pixel centre line via Zhang-Suen thinning.
  4. Split into stroke segments at skeleton junctions.
  5. Iteratively prune tiny corner spurs and join strokes meeting at a plain bend
     (plus collinear continuations across junctions).
  6. Orient strokes downward or left-to-right, sort left-to-right, simplify, and
     save in baseline-relative SVG font units (1000 units/em) to JSON.
"""

from __future__ import annotations

import json
import math
import os
import struct
import zlib
from collections import defaultdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
WOFF_PATH = ROOT / "node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff"
OUT_JSON = ROOT / "src/assets/bebas-strokes.json"
PREVIEW_PNG = Path(
    r"C:\Users\HP\.gemini\antigravity\brain\2fa0920e-d99d-4ea8-b7ca-e32e75de26a7\scratch\bebas-strokes-preview.png"
)

TARGET_CHARS = list("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.")


# ---------------------------------------------------------------------------
# Minimal WOFF / TrueType font parser (stdlib only)
# ---------------------------------------------------------------------------
def load_woff_tables(path: Path) -> dict[str, bytes]:
    data = path.read_bytes()
    sig, _flavor, _length, num_tables = struct.unpack(">4sIIH", data[:14])
    if sig != b"wOFF":
        raise ValueError(f"Expected wOFF signature, got {sig!r}")
    tables: dict[str, bytes] = {}
    for i in range(num_tables):
        tag, offset, comp_len, orig_len, _chk = struct.unpack(
            ">4sIIII", data[44 + i * 20 : 64 + i * 20]
        )
        raw = data[offset : offset + comp_len]
        if comp_len < orig_len:
            raw = zlib.decompress(raw)
        tables[tag.decode("ascii")] = raw
    return tables


def parse_cmap_format4(cmap: bytes) -> dict[int, int]:
    _ver, num_sub = struct.unpack(">HH", cmap[:4])
    chosen_offset = None
    for i in range(num_sub):
        pid, eid, offset = struct.unpack(">HHI", cmap[4 + i * 8 : 12 + i * 8])
        fmt = struct.unpack(">H", cmap[offset : offset + 2])[0]
        if fmt == 4 and (pid == 3 and eid in (1, 10) or pid == 0):
            chosen_offset = offset
            break
    if chosen_offset is None:
        raise ValueError("No format-4 cmap subtable found")

    sub = cmap[chosen_offset:]
    seg_count_x2 = struct.unpack(">H", sub[6:8])[0]
    seg_count = seg_count_x2 // 2
    end_codes = struct.unpack(f">{seg_count}H", sub[14 : 14 + seg_count_x2])
    start_codes = struct.unpack(
        f">{seg_count}H", sub[16 + seg_count_x2 : 16 + 2 * seg_count_x2]
    )
    id_deltas = struct.unpack(
        f">{seg_count}h", sub[16 + 2 * seg_count_x2 : 16 + 3 * seg_count_x2]
    )
    id_range_off_pos = 16 + 3 * seg_count_x2
    id_range_offsets = struct.unpack(
        f">{seg_count}H", sub[id_range_off_pos : id_range_off_pos + seg_count_x2]
    )

    mapping: dict[int, int] = {}
    for s_idx in range(seg_count):
        sc, ec, delta, roff = (
            start_codes[s_idx],
            end_codes[s_idx],
            id_deltas[s_idx],
            id_range_offsets[s_idx],
        )
        if sc == 0xFFFF:
            continue
        for code in range(sc, ec + 1):
            if roff == 0:
                gid = (code + delta) & 0xFFFF
            else:
                word_addr = id_range_off_pos + s_idx * 2 + roff + (code - sc) * 2
                gid = struct.unpack(">H", sub[word_addr : word_addr + 2])[0]
                if gid != 0:
                    gid = (gid + delta) & 0xFFFF
            if gid != 0:
                mapping[code] = gid
    return mapping


def parse_loca(loca: bytes, index_to_loc_format: int, num_glyphs: int) -> list[int]:
    if index_to_loc_format == 0:
        vals = struct.unpack(f">{num_glyphs + 1}H", loca[: (num_glyphs + 1) * 2])
        return [v * 2 for v in vals]
    vals = struct.unpack(f">{num_glyphs + 1}I", loca[: (num_glyphs + 1) * 4])
    return list(vals)


def parse_hmtx(hmtx: bytes, num_hmetrics: int, num_glyphs: int) -> list[tuple[int, int]]:
    metrics: list[tuple[int, int]] = []
    pos = 0
    last_adv = 0
    for _ in range(num_hmetrics):
        adv, lsb = struct.unpack(">Hh", hmtx[pos : pos + 4])
        metrics.append((adv, lsb))
        last_adv = adv
        pos += 4
    for _ in range(num_glyphs - num_hmetrics):
        lsb = struct.unpack(">h", hmtx[pos : pos + 2])[0]
        metrics.append((last_adv, lsb))
        pos += 2
    return metrics


def read_simple_glyph_contours(
    glyf: bytes, offsets: list[int], gid: int
) -> list[list[tuple[float, float, bool]]]:
    """Returns contours as lists of (x, y_ttf, on_curve) in font units."""
    start = offsets[gid]
    end = offsets[gid + 1]
    if start >= end:
        return []
    g = glyf[start:end]
    num_contours = struct.unpack(">h", g[:2])[0]
    if num_contours == 0:
        return []
    if num_contours < 0:
        # Composite glyph
        pos = 10
        out: list[list[tuple[float, float, bool]]] = []
        while True:
            flags, sub_gid = struct.unpack(">HH", g[pos : pos + 4])
            pos += 4
            if flags & 0x0001:  # ARG_1_AND_2_ARE_WORDS
                arg1, arg2 = struct.unpack(">hh", g[pos : pos + 4])
                pos += 4
            else:
                arg1, arg2 = struct.unpack(">bb", g[pos : pos + 2])
                pos += 2
            a, b, c, d = 1.0, 0.0, 0.0, 1.0
            if flags & 0x0008:  # WE_HAVE_A_SCALE
                s = struct.unpack(">h", g[pos : pos + 2])[0] / 16384.0
                a = d = s
                pos += 2
            elif flags & 0x0040:  # WE_HAVE_AN_X_AND_Y_SCALE
                a = struct.unpack(">h", g[pos : pos + 2])[0] / 16384.0
                d = struct.unpack(">h", g[pos + 2 : pos + 4])[0] / 16384.0
                pos += 4
            elif flags & 0x0080:  # WE_HAVE_A_TWO_BY_TWO
                a, b, c, d = [v / 16384.0 for v in struct.unpack(">hhhh", g[pos : pos + 8])]
                pos += 8
            dx = float(arg1) if (flags & 0x0002) else 0.0
            dy = float(arg2) if (flags & 0x0002) else 0.0
            for contour in read_simple_glyph_contours(glyf, offsets, sub_gid):
                out.append([(a * x + c * y + dx, b * x + d * y + dy, on) for (x, y, on) in contour])
            if not (flags & 0x0020):  # MORE_COMPONENTS
                break
        return out

    end_pts = struct.unpack(f">{num_contours}H", g[10 : 10 + num_contours * 2])
    pos = 10 + num_contours * 2
    instr_len = struct.unpack(">H", g[pos : pos + 2])[0]
    pos += 2 + instr_len
    total_pts = end_pts[-1] + 1

    flags_arr: list[int] = []
    while len(flags_arr) < total_pts:
        fl = g[pos]
        pos += 1
        flags_arr.append(fl)
        if fl & 0x08:  # REPEAT
            rep = g[pos]
            pos += 1
            flags_arr.extend([fl] * rep)

    xs: list[int] = []
    cur_x = 0
    for fl in flags_arr:
        if fl & 0x02:  # X_SHORT_VECTOR
            dx = g[pos]
            pos += 1
            cur_x += dx if (fl & 0x10) else -dx
        elif not (fl & 0x10):
            cur_x += struct.unpack(">h", g[pos : pos + 2])[0]
            pos += 2
        xs.append(cur_x)

    ys: list[int] = []
    cur_y = 0
    for fl in flags_arr:
        if fl & 0x04:  # Y_SHORT_VECTOR
            dy = g[pos]
            pos += 1
            cur_y += dy if (fl & 0x20) else -dy
        elif not (fl & 0x20):
            cur_y += struct.unpack(">h", g[pos : pos + 2])[0]
            pos += 2
        ys.append(cur_y)

    contours: list[list[tuple[float, float, bool]]] = []
    prev = 0
    for ep in end_pts:
        pts = [(float(xs[i]), float(ys[i]), bool(flags_arr[i] & 0x01)) for i in range(prev, ep + 1)]
        contours.append(pts)
        prev = ep + 1
    return contours


def contour_to_bezier_segments(
    pts: list[tuple[float, float, bool]]
) -> list[tuple[tuple[float, float], tuple[float, float] | None, tuple[float, float]]]:
    """Converts TrueType contour points to explicit (p0, ctrl_or_None, p1) in SVG baseline coords (y = -y_ttf)."""
    if not pts:
        return []
    svg_pts = [(x, -y, on) for (x, y, on) in pts]
    n = len(svg_pts)
    # Build expanded point ring starting on-curve
    expanded: list[tuple[float, float, bool]] = []
    for i in range(n):
        p = svg_pts[i]
        nxt = svg_pts[(i + 1) % n]
        expanded.append(p)
        if (not p[2]) and (not nxt[2]):
            expanded.append(((p[0] + nxt[0]) * 0.5, (p[1] + nxt[1]) * 0.5, True))

    if not expanded[0][2]:
        # First point is off-curve; rotate or insert midpoint with last
        last = expanded[-1]
        if last[2]:
            expanded = [last] + expanded[:-1]
        else:
            mid = ((last[0] + expanded[0][0]) * 0.5, (last[1] + expanded[0][1]) * 0.5, True)
            expanded = [mid] + expanded

    segs = []
    m = len(expanded)
    i = 0
    while i < m:
        p0 = (expanded[i][0], expanded[i][1])
        nxt = expanded[(i + 1) % m]
        if nxt[2]:
            segs.append((p0, None, (nxt[0], nxt[1])))
            i += 1
        else:
            p2_pt = expanded[(i + 2) % m]
            segs.append((p0, (nxt[0], nxt[1]), (p2_pt[0], p2_pt[1])))
            i += 2
    return segs


def contours_to_svg_path(contours: list[list[tuple[float, float, bool]]]) -> str:
    parts: list[str] = []
    for contour in contours:
        segs = contour_to_bezier_segments(contour)
        if not segs:
            continue
        p0 = segs[0][0]
        parts.append(f"M {p0[0]:.1f} {p0[1]:.1f}")
        for _a, ctrl, b in segs:
            if ctrl is None:
                parts.append(f"L {b[0]:.1f} {b[1]:.1f}")
            else:
                parts.append(f"Q {ctrl[0]:.1f} {ctrl[1]:.1f} {b[0]:.1f} {b[1]:.1f}")
        parts.append("Z")
    return " ".join(parts)


def rasterize_contours_1000px(
    contours: list[list[tuple[float, float, bool]]],
    advance_width: int,
    top_y_svg: float = -950.0,
    height: int = 1300,
    pad: int = 40,
) -> tuple[np.ndarray, int, float]:
    """Rasterizes glyph contours at 1000px scale (1px = 1 font unit) using exact scanline fill."""
    w = max(120, int(math.ceil(advance_width)) + 2 * pad)
    h = height + 2 * pad
    x_offset = float(pad)
    y_offset = float(pad) - top_y_svg

    # Flatten all quadratic Beziers into polygon edges
    polys: list[list[tuple[float, float]]] = []
    for contour in contours:
        segs = contour_to_bezier_segments(contour)
        if not segs:
            continue
        poly: list[tuple[float, float]] = []
        for a, ctrl, b in segs:
            if ctrl is None:
                poly.append((a[0] + x_offset, a[1] + y_offset))
            else:
                steps = 20
                for s in range(steps):
                    t = s / steps
                    mt = 1.0 - t
                    px = mt * mt * a[0] + 2 * mt * t * ctrl[0] + t * t * b[0]
                    py = mt * mt * a[1] + 2 * mt * t * ctrl[1] + t * t * b[1]
                    poly.append((px + x_offset, py + y_offset))
        polys.append(poly)

    img = np.zeros((h, w), dtype=np.uint8)
    # Vectorized scanline even-odd rasterization across y rows
    for y in range(h):
        sy = y + 0.5
        xs_cross: list[float] = []
        for poly in polys:
            n = len(poly)
            for i in range(n):
                x1, y1 = poly[i]
                x2, y2 = poly[(i + 1) % n]
                if (y1 <= sy < y2) or (y2 <= sy < y1):
                    x_int = x1 + (sy - y1) * (x2 - x1) / (y2 - y1)
                    xs_cross.append(x_int)
        if xs_cross:
            xs_cross.sort()
            for j in range(0, len(xs_cross) - 1, 2):
                xl = max(0, int(math.ceil(xs_cross[j] - 0.5)))
                xr = min(w, int(math.floor(xs_cross[j + 1] - 0.5)) + 1)
                if xr > xl:
                    img[y, xl:xr] = 1
    return img, pad, y_offset


# ---------------------------------------------------------------------------
# Vectorized Zhang-Suen Thinning + Skeleton Graph Processing
# ---------------------------------------------------------------------------
def zhang_suen_thin(binary: np.ndarray) -> np.ndarray:
    skel = binary.copy().astype(np.uint8)
    # Crop tightly around foreground to run super fast
    ys, xs = np.nonzero(skel)
    if len(ys) == 0:
        return skel
    y0, y1 = max(1, int(ys.min()) - 2), min(skel.shape[0] - 1, int(ys.max()) + 3)
    x0, x1 = max(1, int(xs.min()) - 2), min(skel.shape[1] - 1, int(xs.max()) + 3)
    sub = skel[y0:y1, x0:x1].copy()

    while True:
        changed = False
        for step in (0, 1):
            p2 = sub[:-2, 1:-1]
            p3 = sub[:-2, 2:]
            p4 = sub[1:-1, 2:]
            p5 = sub[2:, 2:]
            p6 = sub[2:, 1:-1]
            p7 = sub[2:, :-2]
            p8 = sub[1:-1, :-2]
            p9 = sub[:-2, :-2]
            center = sub[1:-1, 1:-1]

            B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
            A = (
                ((p2 == 0) & (p3 == 1)).astype(np.uint8)
                + ((p3 == 0) & (p4 == 1)).astype(np.uint8)
                + ((p4 == 0) & (p5 == 1)).astype(np.uint8)
                + ((p5 == 0) & (p6 == 1)).astype(np.uint8)
                + ((p6 == 0) & (p7 == 1)).astype(np.uint8)
                + ((p7 == 0) & (p8 == 1)).astype(np.uint8)
                + ((p8 == 0) & (p9 == 1)).astype(np.uint8)
                + ((p9 == 0) & (p2 == 1)).astype(np.uint8)
            )
            if step == 0:
                cond3 = (p2 * p4 * p6) == 0
                cond4 = (p4 * p6 * p8) == 0
            else:
                cond3 = (p2 * p4 * p8) == 0
                cond4 = (p2 * p6 * p8) == 0

            mask = (center == 1) & (B >= 2) & (B <= 6) & (A == 1) & cond3 & cond4
            if np.any(mask):
                sub[1:-1, 1:-1][mask] = 0
                changed = True
        if not changed:
            break

    skel[y0:y1, x0:x1] = sub
    return skel


def remove_redundant_l_corners(skel: np.ndarray) -> np.ndarray:
    """Removes 4-connected corner pixels whose deletion preserves local 8-connectivity."""
    out = skel.copy()
    ys, xs = np.nonzero(out)
    for y, x in zip(ys.tolist(), xs.tolist()):
        if y == 0 or x == 0 or y >= out.shape[0] - 1 or x >= out.shape[1] - 1:
            continue
        # Check if pixel participates in a 2x2 L-triangle where removing it keeps neighbors 8-connected
        n = out[y - 1 : y + 2, x - 1 : x + 2].copy()
        n[1, 1] = 0
        pts = list(zip(*np.nonzero(n)))
        if len(pts) < 2 or len(pts) > 3:
            continue
        # Only prune if it has two orthogonal neighbors that already touch each other diagonally
        has_up = n[0, 1] == 1
        has_dn = n[2, 1] == 1
        has_lf = n[1, 0] == 1
        has_rt = n[1, 2] == 1
        if (has_up and has_rt and n.sum() == 2) or (has_up and has_lf and n.sum() == 2) or (has_dn and has_rt and n.sum() == 2) or (has_dn and has_lf and n.sum() == 2):
            out[y, x] = 0
    return out


NEIGHBORS_8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def skeleton_to_strokes(
    skel: np.ndarray, pad_x: float, y_offset: float, spur_threshold: float = 54.0
) -> list[list[list[float]]]:
    """
    Splits skeleton at junctions, prunes tiny corner spurs, joins strokes meeting
    at plain bends (and straight-through collinear junction pairs), orients strokes
    downward or left-to-right, and sorts strokes left-to-right.
    """
    fg_coords = set(zip(*np.nonzero(skel)))
    if not fg_coords:
        return []

    adj: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for y, x in fg_coords:
        adj[(y, x)] = [(y + dy, x + dx) for dy, dx in NEIGHBORS_8 if (y + dy, x + dx) in fg_coords]

    # Identify junction pixels (deg >= 3) and cluster adjacent junction pixels into single junction nodes
    raw_junc = {p for p, nbrs in adj.items() if len(nbrs) >= 3}
    node_id_of: dict[tuple[int, int], int] = {}
    nodes: dict[int, tuple[float, float, str]] = {}  # id -> (y, x, kind)
    next_nid = 0

    visited_j: set[tuple[int, int]] = set()
    for jp in sorted(raw_junc):
        if jp in visited_j:
            continue
        comp = []
        stack = [jp]
        visited_j.add(jp)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for nb in adj[cur]:
                if nb in raw_junc and nb not in visited_j:
                    visited_j.add(nb)
                    stack.append(nb)
        cy = sum(p[0] for p in comp) / len(comp)
        cx = sum(p[1] for p in comp) / len(comp)
        nid = next_nid
        next_nid += 1
        nodes[nid] = (cy, cx, "junction")
        for p in comp:
            node_id_of[p] = nid

    for p, nbrs in adj.items():
        if len(nbrs) != 2 and p not in node_id_of:
            nid = next_nid
            next_nid += 1
            nodes[nid] = (float(p[0]), float(p[1]), "endpoint")
            node_id_of[p] = nid

    # Trace edges between nodes
    edges: list[dict] = []  # {id, u, v, pts: [(y, x), ...]}
    visited_edges: set[tuple[tuple[int, int], tuple[int, int]]] = set()

    def trace_from(start_px: tuple[int, int], first_step: tuple[int, int]) -> list[tuple[int, int]]:
        path = [start_px, first_step]
        prev = start_px
        cur = first_step
        while cur not in node_id_of:
            nbrs = [nb for nb in adj[cur] if nb != prev]
            if not nbrs:
                break
            prev = cur
            cur = nbrs[0]
            path.append(cur)
        return path

    for px, u_nid in sorted(node_id_of.items()):
        for nb in adj[px]:
            if nb in node_id_of:
                v_nid = node_id_of[nb]
                if u_nid == v_nid:
                    continue
                ekey = tuple(sorted((px, nb)))
                if ekey in visited_edges:
                    continue
                visited_edges.add(ekey)
                uy, ux, _ = nodes[u_nid]
                vy, vx, _ = nodes[v_nid]
                edges.append({"u": u_nid, "v": v_nid, "pts": [(uy, ux), (vy, vx)]})
                continue

            if (px, nb) in visited_edges:
                continue
            raw_path = trace_from(px, nb)
            end_px = raw_path[-1]
            v_nid = node_id_of.get(end_px)
            if v_nid is None:
                continue
            visited_edges.add((px, nb))
            visited_edges.add((end_px, raw_path[-2]))
            uy, ux, _ = nodes[u_nid]
            vy, vx, _ = nodes[v_nid]
            pts = [(uy, ux)] + [(float(p[0]), float(p[1])) for p in raw_path[1:-1]] + [(vy, vx)]
            edges.append({"u": u_nid, "v": v_nid, "pts": pts})

    # Handle pure closed loops (0 endpoints and 0 junctions, e.g. 'O' and '0')
    covered_px = set(node_id_of.keys())
    for e in edges:
        for py, px in e["pts"]:
            covered_px.add((int(round(py)), int(round(px))))
    remaining = sorted(fg_coords - covered_px)
    visited_loop: set[tuple[int, int]] = set()
    for start_px in remaining:
        if start_px in visited_loop:
            continue
        # Find top-most pixel in this connected component to split loop naturally
        comp = []
        st = [start_px]
        visited_loop.add(start_px)
        while st:
            cur = st.pop()
            comp.append(cur)
            for nb in adj[cur]:
                if nb in fg_coords and nb not in visited_loop:
                    visited_loop.add(nb)
                    st.append(nb)
        if len(comp) < 8:
            continue
        # Start near top-center and pull counter-clockwise downward along left side
        min_y = min(p[0] for p in comp)
        top_candidates = [p for p in comp if p[0] <= min_y + 4]
        top_px = min(top_candidates, key=lambda p: (p[0], p[1]))
        nbrs = adj[top_px]
        # Prefer stepping left/down first
        first_step = min(nbrs, key=lambda p: (p[1], -p[0]))
        loop_pts = [top_px, first_step]
        prev = top_px
        cur = first_step
        while cur != top_px and len(loop_pts) < len(comp) + 2:
            nxts = [nb for nb in adj[cur] if nb != prev]
            if not nxts:
                break
            prev = cur
            cur = nxts[0]
            loop_pts.append(cur)
        nid = next_nid
        next_nid += 1
        nodes[nid] = (float(top_px[0]), float(top_px[1]), "loop")
        edges.append({"u": nid, "v": nid, "pts": [(float(p[0]), float(p[1])) for p in loop_pts]})

    def arc_len(pts: list[tuple[float, float]]) -> float:
        return sum(
            math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
            for i in range(len(pts) - 1)
        )

    # Iteratively prune tiny corner spurs (leaf edge incident to junction with length < spur_threshold)
    while True:
        deg_map: dict[int, list[int]] = defaultdict(list)
        for ei, e in enumerate(edges):
            if e is None:
                continue
            deg_map[e["u"]].append(ei)
            if e["v"] != e["u"]:
                deg_map[e["v"]].append(ei)

        removed_any = False
        for ei, e in enumerate(edges):
            if e is None or e["u"] == e["v"]:
                continue
            du = len(deg_map[e["u"]])
            dv = len(deg_map[e["v"]])
            is_leaf_junction = (du == 1 and dv >= 3) or (dv == 1 and du >= 3)
            if is_leaf_junction and arc_len(e["pts"]) < spur_threshold:
                edges[ei] = None
                removed_any = True
                break
        if not removed_any:
            break

    edges = [e for e in edges if e is not None]

    # Step A: Join collinear straight-through pairs across junctions FIRST (so stems of P, R, B, H, E, F, A, 4 stay whole!)
    def unit_tangent_at_node(edge: dict, nid: int) -> tuple[float, float]:
        pts = edge["pts"]
        pts_from_n = list(pts) if edge["u"] == nid else list(reversed(pts))
        acc = 0.0
        target = pts_from_n[-1]
        for k in range(1, len(pts_from_n)):
            acc += math.hypot(pts_from_n[k][0] - pts_from_n[k - 1][0], pts_from_n[k][1] - pts_from_n[k - 1][1])
            if acc >= 22.0:
                target = pts_from_n[k]
                break
        dy = target[0] - pts_from_n[0][0]
        dx = target[1] - pts_from_n[0][1]
        mag = math.hypot(dy, dx) or 1.0
        return (dy / mag, dx / mag)

    while True:
        deg_map = defaultdict(list)
        for ei, e in enumerate(edges):
            if e is None or e["u"] == e["v"]:
                continue
            deg_map[e["u"]].append(ei)
            deg_map[e["v"]].append(ei)

        merged = False
        for nid, inc in deg_map.items():
            if len(inc) < 3:
                continue
            best_pair = None
            best_dot = -0.84  # cos(147 deg) -> straight-through continuation
            for a_i in range(len(inc)):
                for b_i in range(a_i + 1, len(inc)):
                    ei1, ei2 = inc[a_i], inc[b_i]
                    t1 = unit_tangent_at_node(edges[ei1], nid)
                    t2 = unit_tangent_at_node(edges[ei2], nid)
                    dot = t1[0] * t2[0] + t1[1] * t2[1]
                    if dot < best_dot:
                        best_dot = dot
                        best_pair = (ei1, ei2)
            if best_pair is not None:
                ei1, ei2 = best_pair
                e1, e2 = edges[ei1], edges[ei2]
                pts1 = list(e1["pts"])
                if e1["u"] == nid:
                    pts1.reverse()
                    other1 = e1["v"]
                else:
                    other1 = e1["u"]
                pts2 = list(e2["pts"])
                if e2["v"] == nid:
                    pts2.reverse()
                    other2 = e2["u"]
                else:
                    other2 = e2["v"]
                edges[ei1] = {"u": other1, "v": other2, "pts": pts1 + pts2[1:]}
                edges[ei2] = None
                merged = True
                break
        if not merged:
            break

    edges = [e for e in edges if e is not None]

    # Step B: Join strokes meeting at degree-2 nodes (plain bends, including cleaned spur corners)
    while True:
        deg_map = defaultdict(list)
        for ei, e in enumerate(edges):
            if e is None or e["u"] == e["v"]:
                continue
            deg_map[e["u"]].append(ei)
            deg_map[e["v"]].append(ei)

        merged = False
        for nid, inc in deg_map.items():
            if len(inc) != 2:
                continue
            ei1, ei2 = inc
            if ei1 == ei2:
                continue
            e1, e2 = edges[ei1], edges[ei2]
            if e1 is None or e2 is None:
                continue
            pts1 = list(e1["pts"])
            if e1["u"] == nid:
                pts1.reverse()
                other1 = e1["v"]
            else:
                other1 = e1["u"]

            pts2 = list(e2["pts"])
            if e2["v"] == nid:
                pts2.reverse()
                other2 = e2["u"]
            else:
                other2 = e2["v"]

            edges[ei1] = {"u": other1, "v": other2, "pts": pts1 + pts2[1:]}
            edges[ei2] = None
            merged = True
            break
        if not merged:
            break

    edges = [e for e in edges if e is not None and arc_len(e["pts"]) >= 12.0]

    # Simplify via Ramer-Douglas-Peucker
    def rdp(pts: list[tuple[float, float]], eps: float) -> list[tuple[float, float]]:
        if len(pts) < 3:
            return pts
        sy, sx = pts[0]
        ey, ex = pts[-1]
        dy, dx = ey - sy, ex - sx
        seg_len = math.hypot(dy, dx)
        max_d = -1.0
        idx = 0
        for i in range(1, len(pts) - 1):
            py, px = pts[i]
            if seg_len < 1e-6:
                d = math.hypot(py - sy, px - sx)
            else:
                d = abs(dy * (px - sx) - dx * (py - sy)) / seg_len
            if d > max_d:
                max_d = d
                idx = i
        if max_d > eps:
            left = rdp(pts[: idx + 1], eps)
            right = rdp(pts[idx:], eps)
            return left[:-1] + right
        return [pts[0], pts[-1]]

    # Convert to baseline-relative SVG font units and orient: pulled downward or left-to-right
    strokes_out: list[list[list[float]]] = []
    for e in edges:
        pts_font = [(px - pad_x, py - y_offset) for (py, px) in e["pts"]]
        is_closed = len(pts_font) >= 4 and math.hypot(pts_font[0][0] - pts_font[-1][0], pts_font[0][1] - pts_font[-1][1]) < 15.0

        if is_closed:
            # Rotate closed loop (e.g. O, 0, D) to start near top-left/top-center and sweep downward along left side
            ring = pts_font[:-1]
            top_idx = min(range(len(ring)), key=lambda i: (ring[i][1], ring[i][0]))
            ring = ring[top_idx:] + ring[:top_idx]
            # Pick direction whose early steps go leftward/downward (or rightward for D-like top bar)
            if len(ring) >= 3 and ring[1][0] > ring[-1][0] and abs(ring[1][1] - ring[0][1]) > 10:
                ring = [ring[0]] + list(reversed(ring[1:]))
            pts_font = ring + [ring[0]]

        pts_simp = rdp([(y, x) for (x, y) in pts_font], eps=3.2)
        pts_xy = [(x, y) for (y, x) in pts_simp]

        if not is_closed and len(pts_xy) >= 2:
            sx, sy = pts_xy[0]
            ex, ey = pts_xy[-1]
            dx = ex - sx
            dy = ey - sy
            if abs(dx) > abs(dy) * 1.35:
                if sx > ex:
                    pts_xy.reverse()
            else:
                if sy > ey:
                    pts_xy.reverse()

        strokes_out.append([[round(x, 1), round(y, 1)] for (x, y) in pts_xy])

    # Handle dot/punctuation glyphs whose skeleton is a single short point (like '.')
    if not strokes_out:
        ys_fg, xs_fg = np.nonzero(skel)
        if len(ys_fg) > 0:
            cx = float(xs_fg.mean()) - pad_x
            cy = float(ys_fg.mean()) - y_offset
            strokes_out.append([[round(cx - 8.0, 1), round(cy - 8.0, 1)], [round(cx + 8.0, 1), round(cy + 8.0, 1)]])

    # Sort strokes in painting order: left to right (min x, then start x, then start y top-to-bottom)
    strokes_out.sort(key=lambda s: (min(p[0] for p in s), s[0][0], s[0][1]))
    return strokes_out


# ---------------------------------------------------------------------------
# Pure Python RGBA PNG writer for visual verification contact sheet
# ---------------------------------------------------------------------------
def write_png(path: Path, rgb: np.ndarray) -> None:
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def draw_line_on_rgb(img: np.ndarray, x0: float, y0: float, x1: float, y1: float, color: tuple[int, int, int], r: int = 2) -> None:
    steps = max(2, int(math.hypot(x1 - x0, y1 - y0) * 1.5))
    h, w, _ = img.shape
    for s in range(steps + 1):
        t = s / steps
        cx = int(round(x0 + (x1 - x0) * t))
        cy = int(round(y0 + (y1 - y0) * t))
        y_lo, y_hi = max(0, cy - r), min(h, cy + r + 1)
        x_lo, x_hi = max(0, cx - r), min(w, cx + r + 1)
        img[y_lo:y_hi, x_lo:x_hi] = color


def main() -> None:
    tables = load_woff_tables(WOFF_PATH)
    units_per_em = struct.unpack(">H", tables["head"][18:20])[0]
    index_to_loc_fmt = struct.unpack(">h", tables["head"][50:52])[0]
    num_glyphs = struct.unpack(">H", tables["maxp"][4:6])[0]
    ascender, descender, _gap = struct.unpack(">hhh", tables["hhea"][4:10])
    num_hmetrics = struct.unpack(">H", tables["hhea"][34:36])[0]
    cap_height = struct.unpack(">h", tables["OS/2"][88:90])[0]

    cmap = parse_cmap_format4(tables["cmap"])
    loca_offsets = parse_loca(tables["loca"], index_to_loc_fmt, num_glyphs)
    hmtx = parse_hmtx(tables["hmtx"], num_hmetrics, num_glyphs)

    glyphs_out: dict[str, dict] = {}
    space_gid = cmap.get(ord(" "))
    space_adv = hmtx[space_gid][0] if space_gid is not None else 250

    palette = [
        (121, 11, 19),
        (24, 96, 168),
        (26, 132, 74),
        (184, 94, 18),
        (122, 42, 138),
    ]

    # Preview sheet (8 cols x 5 rows, 180x220 cells)
    cols, rows = 8, 5
    cw, ch = 180, 230
    preview = np.full((rows * ch, cols * cw, 3), (255, 244, 228), dtype=np.uint8)

    for idx, ch_str in enumerate(TARGET_CHARS):
        gid = cmap[ord(ch_str)]
        adv, _lsb = hmtx[gid]
        contours = read_simple_glyph_contours(tables["glyf"], loca_offsets, gid)
        svg_path = contours_to_svg_path(contours)

        bitmap, pad_x, y_offset = rasterize_contours_1000px(contours, adv)
        skel = zhang_suen_thin(bitmap)
        skel = remove_redundant_l_corners(skel)
        strokes = skeleton_to_strokes(skel, pad_x, y_offset, spur_threshold=54.0)

        glyphs_out[ch_str] = {
            "advanceWidth": adv,
            "path": svg_path,
            "strokes": strokes,
        }

        # Render cell preview
        rc = idx // cols
        cc = idx % cols
        ox, oy = cc * cw + 24, rc * ch + 180
        scale = 0.21
        # Faint silhouette
        ys, xs = np.nonzero(bitmap)
        for py, px in zip(ys[::2], xs[::2]):
            gx = px - pad_x
            gy = py - y_offset
            sx = int(round(ox + gx * scale))
            sy = int(round(oy + gy * scale))
            if cc * cw <= sx < (cc + 1) * cw and rc * ch <= sy < (rc + 1) * ch:
                preview[sy, sx] = (232, 212, 192)
        for s_i, stroke in enumerate(strokes):
            col = palette[s_i % len(palette)]
            for k in range(len(stroke) - 1):
                draw_line_on_rgb(
                    preview,
                    ox + stroke[k][0] * scale,
                    oy + stroke[k][1] * scale,
                    ox + stroke[k + 1][0] * scale,
                    oy + stroke[k + 1][1] * scale,
                    col,
                    r=1,
                )
            # Green dot at stroke start, dark ring at end
            sx0 = ox + stroke[0][0] * scale
            sy0 = oy + stroke[0][1] * scale
            draw_line_on_rgb(preview, sx0, sy0, sx0, sy0, (0, 160, 60), r=3)

    payload = {
        "font": "Bebas Neue",
        "unitsPerEm": units_per_em,
        "capHeight": cap_height,
        "ascender": ascender,
        "descender": descender,
        "spaceAdvanceWidth": space_adv,
        "glyphs": glyphs_out,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    write_png(PREVIEW_PNG, preview)
    print(f"Extracted {len(glyphs_out)} Bebas Neue glyphs -> {OUT_JSON} ({OUT_JSON.stat().st_size} bytes)")
    for k in ["P", "O", "R", "T", "F", "L", "I", "V", "Y", "A", "S", "E", "G", "4", "8", "."]:
        print(f"  {k}: {len(glyphs_out[k]['strokes'])} strokes -> {glyphs_out[k]['strokes']}")


if __name__ == "__main__":
    main()
