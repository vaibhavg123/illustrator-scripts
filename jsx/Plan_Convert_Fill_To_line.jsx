#target illustrator
/*
  Plan_Fill_To_Centerline.jsx
  ------------------------------------------------------------------
  Converts the SELECTED filled shapes (thin bands, walls drawn as outlines,
  slivers, L / U / C shaped bands, curved bands ...) into stroke-only lines
  that run through the EXACT CENTER of the fill.

  Select the filled paths (or groups containing them), then run the script.

  HOW THE CENTER IS FOUND
  1. BAND (most shapes): a closed outline that is a line "thickened" on both
     sides (rectangle, L / U / C shapes, curved bands, extra points allowed,
     flat OR rounded / pointed ends).  The line runs out to the very tips.
     The two long sides are paired point by point and the line runs through
     the midpoints - Bezier handles are averaged too, so curves stay curves.
  2. TRIANGLE sliver: from the middle of its short edge to the far tip.
  3. FALLBACK: straight-edged elongated polygons are sliced across their long
     axis and the midpoints of the slices are joined (then simplified).
  Shapes that are not line-like (squares, blobs, T / cross shapes, shapes with
  holes) are NOT converted; they stay selected and are counted in the message.

  RESULT
  - a new open path, stroke only (no fill), butt caps, mitre joins
  - stroke colour  = the fill colour of the original (or STROKE_COLOR)
  - stroke weight  = STROKE_WIDTH (a number, e.g. 0.5) or "match" = the
                     thickness of the original band
  - the original fill is NOT deleted: it moves to the hidden layer
    "Fill paths (original, hidden)"   (ORIGINAL_ACTION: "keep" / "delete" are also possible)
*/
(function () {
    if (app.documents.length === 0) { alert("Open the file first."); return; }
    var doc = app.activeDocument;

    var CFG = {
        STROKE_WIDTH: 0.5,            // number (pt)  or  "match"  (= thickness of the original band)
        STROKE_COLOR: null,           // null = use the fill colour,  or [r, g, b]  e.g. [0, 0, 255]
        ORIGINAL_ACTION: "hide-layer",// "hide-layer" | "keep" | "delete"
        ORIGINALS_LAYER: "Fill paths (original, hidden)",
        EXTEND_ENDS: 0,               // pt: lengthen both ends of every line beyond the fill (0 = end exactly at the fill)
        MIN_ASPECT: 2.0,              // length / thickness must be at least this (else "not line-like")
        MAX_CAP_POINTS: 3,            // points allowed in a rounded / pointed end cap
        CAP_PENALTY: 0.12,            // prefers the simplest pairing (flat caps) when two pairings look alike
        DUP_TOL: 0.0001,              // points closer than this are merged
        COLLINEAR_TOL: 0.0005,        // straight points on a straight run are removed (relative)
        SLICES: 120,                  // fallback slicing resolution
        SIMPLIFY_TOL: 0.05            // fallback: polyline simplification (pt)
    };

    // ------------------------------------------------------------------ geometry helpers
    function dist(a, b) { var dx = a[0] - b[0], dy = a[1] - b[1]; return Math.sqrt(dx * dx + dy * dy); }
    function same(a, b, t) { return Math.abs(a[0] - b[0]) <= t && Math.abs(a[1] - b[1]) <= t; }
    function isStraightPt(p) { return same(p.l, p.a, 1e-6) && same(p.r, p.a, 1e-6); }
    function mid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }

    function readPoints(path) {
        var pp = path.pathPoints, n = pp.length, out = [];
        for (var i = 0; i < n; i++) out.push({ a: pp[i].anchor, l: pp[i].leftDirection, r: pp[i].rightDirection });
        return out;
    }
    // remove duplicate points and redundant collinear straight points (closed polygon)
    function cleanPoints(pts) {
        var out = [], i, p;
        for (i = 0; i < pts.length; i++) {
            p = pts[i];
            if (out.length && same(out[out.length - 1].a, p.a, CFG.DUP_TOL)) { out[out.length - 1].r = p.r; continue; }
            out.push({ a: p.a, l: p.l, r: p.r });
        }
        while (out.length > 1 && same(out[0].a, out[out.length - 1].a, CFG.DUP_TOL)) { out[0].l = out[out.length - 1].l; out.pop(); }
        var changed = true;
        while (changed && out.length > 3) {
            changed = false;
            for (i = 0; i < out.length; i++) {
                var pr = out[(i + out.length - 1) % out.length], cu = out[i], nx = out[(i + 1) % out.length];
                if (!isStraightPt(cu) || !same(pr.r, pr.a, 1e-6) || !same(nx.l, nx.a, 1e-6)) continue;
                var ux = cu.a[0] - pr.a[0], uy = cu.a[1] - pr.a[1], vx = nx.a[0] - cu.a[0], vy = nx.a[1] - cu.a[1];
                var cr = ux * vy - uy * vx, ln = Math.sqrt(ux * ux + uy * uy) * Math.sqrt(vx * vx + vy * vy);
                if (ln > 0 && Math.abs(cr) / ln <= CFG.COLLINEAR_TOL && (ux * vx + uy * vy) > 0) { out.splice(i, 1); changed = true; break; }
            }
        }
        return out;
    }
    function polyLength(pts) { var s = 0; for (var i = 0; i < pts.length; i++) s += dist(pts[i].a, pts[(i + 1) % pts.length].a); return s; }
    function median(arr) { var s = arr.slice(0).sort(function (a, b) { return a - b; }); return s[Math.floor(s.length / 2)]; }

    // ---- 1. band: two sides paired point by point (flat OR rounded / pointed end caps) -------------
    // outline = side A (m points) + end cap 1 (k1 points) + side B (m points) + end cap 2 (k2 points)
    function capExtent(pts, from, count, base, dir) {      // furthest reach of a cap along the line direction
        var n = pts.length, best = 0, i, s, t, u, p, q, x, y, d;
        for (i = 0; i <= count; i++) {
            p = pts[(from + i) % n]; q = pts[(from + i + 1) % n];
            for (s = 0; s <= 10; s++) {
                t = s / 10; u = 1 - t;
                x = u * u * u * p.a[0] + 3 * u * u * t * p.r[0] + 3 * u * t * t * q.l[0] + t * t * t * q.a[0];
                y = u * u * u * p.a[1] + 3 * u * u * t * p.r[1] + 3 * u * t * t * q.l[1] + t * t * t * q.a[1];
                d = (x - base[0]) * dir[0] + (y - base[1]) * dir[1];
                if (d > best) best = d;
            }
        }
        return best;
    }
    function bandCenter(pts) {
        var n = pts.length, best = null, k1, k2, s, j, m, rem, sum, score;
        for (k1 = 0; k1 <= CFG.MAX_CAP_POINTS; k1++) for (k2 = 0; k2 <= CFG.MAX_CAP_POINTS; k2++) {
            rem = n - k1 - k2;
            if (rem < 4 || rem % 2 !== 0) continue;
            m = rem / 2;
            for (s = 0; s < n; s++) {
                sum = 0;
                for (j = 0; j < m; j++) sum += dist(pts[(s + j) % n].a, pts[(s + m + k1 + (m - 1 - j)) % n].a);
                score = (sum / m) * (1 + CFG.CAP_PENALTY * (k1 + k2));
                if (!best || score < best.score - 1e-9) best = { score: score, k1: k1, k2: k2, s: s, m: m };
            }
        }
        if (!best) return null;
        var out = [], d = [], A, B;
        m = best.m; s = best.s; k1 = best.k1; k2 = best.k2;
        for (j = 0; j < m; j++) {
            A = pts[(s + j) % n]; B = pts[(s + m + k1 + (m - 1 - j)) % n];        // B walked backwards: its handles swap
            out.push({ a: mid(A.a, B.a), l: mid(A.l, B.r), r: mid(A.r, B.l) });
            d.push(dist(A.a, B.a));
        }
        var width = median(d), lenA = 0;
        for (j = 0; j < m - 1; j++) lenA += dist(out[j].a, out[j + 1].a);
        // rounded / pointed caps: run the line out to the very tip of the shape
        var dx, dy, ln, tip, ext;
        if (k1 > 0 && m >= 2) {                                         // cap between side A end and side B start
            dx = out[m - 1].a[0] - out[m - 2].a[0]; dy = out[m - 1].a[1] - out[m - 2].a[1]; ln = Math.sqrt(dx * dx + dy * dy);
            if (ln > 0) {
                dx /= ln; dy /= ln;
                ext = capExtent(pts, (s + m - 1) % n, k1, out[m - 1].a, [dx, dy]);
                lenA += ext;
                if (ext > 1e-6) { tip = [out[m - 1].a[0] + dx * ext, out[m - 1].a[1] + dy * ext]; out[m - 1].r = out[m - 1].a; out.push({ a: tip, l: tip, r: tip }); }
            }
        }
        if (k2 > 0 && m >= 2) {                                         // cap between side B end and side A start
            dx = out[0].a[0] - out[1].a[0]; dy = out[0].a[1] - out[1].a[1]; ln = Math.sqrt(dx * dx + dy * dy);
            if (ln > 0) {
                dx /= ln; dy /= ln;
                ext = capExtent(pts, (s + m + k1 + m - 1) % n, k2, out[0].a, [dx, dy]);
                lenA += ext;
                if (ext > 1e-6) { tip = [out[0].a[0] + dx * ext, out[0].a[1] + dy * ext]; out[0].l = out[0].a; out.unshift({ a: tip, l: tip, r: tip }); }
            }
        }
        if (width <= 0 || lenA < CFG.MIN_ASPECT * width) return null;
        return { pts: out, width: width, method: "band" };
    }

    // ---- 2. triangle sliver ---------------------------------------------------------------
    function triangleCenter(pts) {
        if (pts.length !== 3) return null;
        var e = [dist(pts[0].a, pts[1].a), dist(pts[1].a, pts[2].a), dist(pts[2].a, pts[0].a)], k = 0, i;
        for (i = 1; i < 3; i++) if (e[i] < e[k]) k = i;
        var base = e[k], others = Math.max(e[(k + 1) % 3], e[(k + 2) % 3]);
        if (base <= 0 || others < CFG.MIN_ASPECT * base) return null;
        var p0 = pts[k].a, p1 = pts[(k + 1) % 3].a, apex = pts[(k + 2) % 3].a, mp = mid(p0, p1);
        return { pts: [{ a: mp, l: mp, r: mp }, { a: apex, l: apex, r: apex }], width: base / 2, method: "triangle" };
    }

    // ---- 3. fallback: slice a straight-edged elongated polygon ---------------------------------
    function flatten(pts) {                      // closed polygon incl. Bezier segments -> straight vertices
        var out = [], n = pts.length, i, s, p, q, t, u, x, y;
        for (i = 0; i < n; i++) {
            p = pts[i]; q = pts[(i + 1) % n];
            out.push(p.a);
            if (!same(p.r, p.a, 1e-6) || !same(q.l, q.a, 1e-6)) {
                for (s = 1; s < 10; s++) {
                    t = s / 10; u = 1 - t;
                    x = u * u * u * p.a[0] + 3 * u * u * t * p.r[0] + 3 * u * t * t * q.l[0] + t * t * t * q.a[0];
                    y = u * u * u * p.a[1] + 3 * u * u * t * p.r[1] + 3 * u * t * t * q.l[1] + t * t * t * q.a[1];
                    out.push([x, y]);
                }
            }
        }
        return out;
    }
    function simplifyLine(pl, tol) {             // Douglas-Peucker
        if (pl.length < 3) return pl;
        var a = pl[0], b = pl[pl.length - 1], dmax = 0, idx = 0, i;
        var dx = b[0] - a[0], dy = b[1] - a[1], ln = Math.sqrt(dx * dx + dy * dy);
        for (i = 1; i < pl.length - 1; i++) {
            var dd = ln > 0 ? Math.abs(dx * (pl[i][1] - a[1]) - dy * (pl[i][0] - a[0])) / ln : dist(pl[i], a);
            if (dd > dmax) { dmax = dd; idx = i; }
        }
        if (dmax <= tol) return [a, b];
        var l = simplifyLine(pl.slice(0, idx + 1), tol), r = simplifyLine(pl.slice(idx), tol);
        return l.slice(0, l.length - 1).concat(r);
    }
    function sliceCenter(pts) {
        var poly = flatten(pts), n = poly.length, i, cx = 0, cy = 0;
        for (i = 0; i < n; i++) { cx += poly[i][0]; cy += poly[i][1]; }
        cx /= n; cy /= n;
        var sxx = 0, sxy = 0, syy = 0;
        for (i = 0; i < n; i++) { var dx = poly[i][0] - cx, dy = poly[i][1] - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
        var th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(th), uy = Math.sin(th), vx = -uy, vy = ux;
        var tmin = 1e30, tmax = -1e30, vmin = 1e30, vmax = -1e30;
        for (i = 0; i < n; i++) {
            var t = (poly[i][0] - cx) * ux + (poly[i][1] - cy) * uy, v = (poly[i][0] - cx) * vx + (poly[i][1] - cy) * vy;
            if (t < tmin) tmin = t; if (t > tmax) tmax = t; if (v < vmin) vmin = v; if (v > vmax) vmax = v;
        }
        var L = tmax - tmin, W = vmax - vmin;
        if (L <= 0 || W <= 0 || L < CFG.MIN_ASPECT * W) return null;
        var line = [], widths = [], k, eps = L * 1e-4;
        for (k = 0; k <= CFG.SLICES; k++) {
            var tk = tmin + eps + (L - 2 * eps) * k / CFG.SLICES, vs = [];
            for (i = 0; i < n; i++) {
                var a = poly[i], b = poly[(i + 1) % n];
                var ta = (a[0] - cx) * ux + (a[1] - cy) * uy, tb = (b[0] - cx) * ux + (b[1] - cy) * uy;
                if ((ta - tk) * (tb - tk) < 0) {
                    var f = (tk - ta) / (tb - ta);
                    var px = a[0] + (b[0] - a[0]) * f, py = a[1] + (b[1] - a[1]) * f;
                    vs.push((px - cx) * vx + (py - cy) * vy);
                }
            }
            if (vs.length === 0) continue;
            if (vs.length !== 2) return null;                      // concave / branching: not a simple band
            var vm = (vs[0] + vs[1]) / 2;
            line.push([cx + ux * tk + vx * vm, cy + uy * tk + vy * vm]);
            widths.push(Math.abs(vs[0] - vs[1]));
        }
        if (line.length < 2) return null;
        line = simplifyLine(line, CFG.SIMPLIFY_TOL);
        var out = [];
        for (i = 0; i < line.length; i++) out.push({ a: line[i], l: line[i], r: line[i] });
        return { pts: out, width: median(widths), method: "slice" };
    }

    // ---- validation: the whole centerline must lie inside the original fill ----
    function insidePoly(poly, x, y) {
        var inside = false, i, j = poly.length - 1;
        for (i = 0; i < poly.length; i++) {
            var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
            if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
            j = i;
        }
        return inside;
    }
    function lineInside(res, pts) {
        var poly = flatten(pts), i, s, t, u, p, q, x, y, n = res.pts.length;
        for (i = 0; i < n - 1; i++) {
            p = res.pts[i]; q = res.pts[i + 1];
            for (s = 1; s < 10; s++) {                                   // interior samples (end points lie on the outline)
                t = s / 10; u = 1 - t;
                x = u * u * u * p.a[0] + 3 * u * u * t * p.r[0] + 3 * u * t * t * q.l[0] + t * t * t * q.a[0];
                y = u * u * u * p.a[1] + 3 * u * u * t * p.r[1] + 3 * u * t * t * q.l[1] + t * t * t * q.a[1];
                if (!insidePoly(poly, x, y)) return false;
            }
            if (i > 0 && !insidePoly(poly, p.a[0], p.a[1])) return false;  // inner corners
        }
        return true;
    }

    function polyArea(poly) {
        var a = 0, i, j = poly.length - 1;
        for (i = 0; i < poly.length; i++) { a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); j = i; }
        return Math.abs(a / 2);
    }
    function lineLength(res) {
        var len = 0, i, s, t, u, p, q, x, y, px, py, n = res.pts.length;
        for (i = 0; i < n - 1; i++) {
            p = res.pts[i]; q = res.pts[i + 1]; px = p.a[0]; py = p.a[1];
            for (s = 1; s <= 10; s++) {
                t = s / 10; u = 1 - t;
                x = u * u * u * p.a[0] + 3 * u * u * t * p.r[0] + 3 * u * t * t * q.l[0] + t * t * t * q.a[0];
                y = u * u * u * p.a[1] + 3 * u * u * t * p.r[1] + 3 * u * t * t * q.l[1] + t * t * t * q.a[1];
                len += Math.sqrt((x - px) * (x - px) + (y - py) * (y - py)); px = x; py = y;
            }
        }
        return len;
    }
    // the line must account for the whole fill:  area ~= thickness x length   (rejects T / cross / blob shapes)
    function coverageOk(res, pts) {
        var len = lineLength(res);
        if (len <= 0 || res.width <= 0) return false;
        var eff = polyArea(flatten(pts)) / len, ratio = eff / res.width;
        return ratio >= 0.55 && ratio <= 1.6;
    }
    // drop duplicate points and redundant points that lie on a straight run
    function tidyLine(res) {
        var p = res.pts, out = [], i;
        for (i = 0; i < p.length; i++) {
            if (out.length && same(out[out.length - 1].a, p[i].a, CFG.DUP_TOL)) { out[out.length - 1].r = p[i].r; continue; }
            out.push(p[i]);
        }
        var changed = true;
        while (changed && out.length > 2) {
            changed = false;
            for (i = 1; i < out.length - 1; i++) {
                var pr = out[i - 1], cu = out[i], nx = out[i + 1];
                if (!isStraightPt(cu) || !same(pr.r, pr.a, 1e-6) || !same(nx.l, nx.a, 1e-6)) continue;
                var ux = cu.a[0] - pr.a[0], uy = cu.a[1] - pr.a[1], vx = nx.a[0] - cu.a[0], vy = nx.a[1] - cu.a[1];
                var cr = ux * vy - uy * vx, ln = Math.sqrt(ux * ux + uy * uy) * Math.sqrt(vx * vx + vy * vy);
                if (ln > 0 && Math.abs(cr) / ln <= CFG.COLLINEAR_TOL && (ux * vx + uy * vy) > 0) { out.splice(i, 1); changed = true; break; }
            }
        }
        res.pts = out;
        return res;
    }

    function extendEnds(res, e) {
        var p = res.pts, n = p.length, dx, dy, ln, a, b;
        a = p[0].a; b = p[1].a; dx = a[0] - b[0]; dy = a[1] - b[1]; ln = Math.sqrt(dx * dx + dy * dy);
        if (ln > 0) { var t0 = [a[0] + dx / ln * e, a[1] + dy / ln * e]; p[0].l = p[0].a; p.unshift({ a: t0, l: t0, r: t0 }); n++; }
        a = p[n - 1].a; b = p[n - 2].a; dx = a[0] - b[0]; dy = a[1] - b[1]; ln = Math.sqrt(dx * dx + dy * dy);
        if (ln > 0) { var t1 = [a[0] + dx / ln * e, a[1] + dy / ln * e]; p[n - 1].r = p[n - 1].a; p.push({ a: t1, l: t1, r: t1 }); }
    }

    function centerline(path) {
        var raw = readPoints(path);
        var pts = cleanPoints(raw);
        if (pts.length < 3) return null;
        var cands = [triangleCenter, bandCenter, sliceCenter], i, res;
        for (i = 0; i < cands.length; i++) {
            res = cands[i](pts);
            if (!res) continue;
            res = tidyLine(res);
            if (res.pts.length >= 2 && lineInside(res, pts) && coverageOk(res, pts)) {
                if (CFG.EXTEND_ENDS) extendEnds(res, CFG.EXTEND_ENDS);
                return res;
            }
        }
        return null;
    }

    // ------------------------------------------------------------------ collect the selection
    var sel = doc.selection, targets = [], skippedNoFill = 0, skippedOpen = 0, skippedCompound = 0;
    function addPath(p) {
        try {
            if (p.typename !== "PathItem") return;
            if (!p.filled) { skippedNoFill++; return; }
            if (!p.closed) { skippedOpen++; return; }
            targets.push(p);
        } catch (e) {}
    }
    function walk(it) {
        var t = it.typename, i;
        if (t === "PathItem") addPath(it);
        else if (t === "CompoundPathItem") skippedCompound++;
        else if (t === "GroupItem") { var ch = it.pageItems; for (i = 0; i < ch.length; i++) walk(ch[i]); }
    }
    if (!sel || sel.length === 0 || typeof sel === "string") { alert("Select the filled paths you want to convert, then run the script again."); return; }
    for (var si = 0; si < sel.length; si++) walk(sel[si]);
    if (!targets.length) {
        alert("No closed, filled paths in the selection." + (skippedCompound ? "\n(" + skippedCompound + " compound paths are skipped.)" : ""));
        return;
    }

    // ------------------------------------------------------------------ convert
    var origLayer = null;
    function getOrigLayer() {
        if (origLayer) return origLayer;
        for (var i = 0; i < doc.layers.length; i++) { if (doc.layers[i].name === CFG.ORIGINALS_LAYER) origLayer = doc.layers[i]; }
        if (!origLayer) { origLayer = doc.layers.add(); origLayer.name = CFG.ORIGINALS_LAYER; }
        try { origLayer.locked = false; origLayer.visible = true; } catch (e) {}
        return origLayer;
    }
    var created = [], failed = [], methods = { band: 0, triangle: 0, slice: 0 }, k;
    for (k = 0; k < targets.length; k++) {
        var src = targets[k], res = null;
        try { res = centerline(src); } catch (e) { res = null; }
        if (!res) { failed.push(src); continue; }
        try {
            var np = src.parent.pathItems.add();
            for (var q = 0; q < res.pts.length; q++) {
                var pt = np.pathPoints.add();
                pt.anchor = res.pts[q].a; pt.leftDirection = res.pts[q].l; pt.rightDirection = res.pts[q].r;
            }
            np.closed = false; np.filled = false; np.stroked = true;
            if (CFG.STROKE_COLOR) { var c = new RGBColor(); c.red = CFG.STROKE_COLOR[0]; c.green = CFG.STROKE_COLOR[1]; c.blue = CFG.STROKE_COLOR[2]; np.strokeColor = c; }
            else { try { np.strokeColor = src.fillColor; } catch (e) { var bk = new RGBColor(); np.strokeColor = bk; } }
            np.strokeWidth = (CFG.STROKE_WIDTH === "match") ? res.width : CFG.STROKE_WIDTH;
            try { np.strokeCap = StrokeCap.BUTTCAP; np.strokeJoin = StrokeJoin.MITERENDJOIN; } catch (e) {}
            try { np.opacity = src.opacity; } catch (e) {}
            try { np.move(src, ElementPlacement.PLACEBEFORE); } catch (e) {}
            created.push(np); methods[res.method]++;
            if (CFG.ORIGINAL_ACTION === "delete") { src.remove(); }
            else if (CFG.ORIGINAL_ACTION === "hide-layer") { try { src.move(getOrigLayer(), ElementPlacement.PLACEATBEGINNING); } catch (e) { try { src.locked = false; src.move(getOrigLayer(), ElementPlacement.PLACEATBEGINNING); } catch (e2) {} } }
        } catch (eNew) { failed.push(src); }
    }
    if (origLayer && CFG.ORIGINAL_ACTION === "hide-layer") { try { origLayer.visible = false; } catch (e) {} }

    // selection: the shapes that could not be converted (so you can see them), otherwise the new lines
    try { doc.selection = null; doc.selection = failed.length ? failed : created; } catch (e) {}
    app.redraw();
    alert("Converted " + created.length + " filled shape(s) to centerlines" +
          " (band: " + methods.band + ", triangle: " + methods.triangle + ", slice: " + methods.slice + ")." +
          (failed.length ? "\n\n" + failed.length + " shape(s) were not line-like (square, blob, T/cross shape...) and were left unchanged - they are now selected." : "") +
          (skippedNoFill || skippedOpen || skippedCompound ? "\nSkipped: " + skippedNoFill + " without fill, " + skippedOpen + " open, " + skippedCompound + " compound." : "") +
          (CFG.ORIGINAL_ACTION === "hide-layer" ? "\nOriginals are on the hidden layer \"" + CFG.ORIGINALS_LAYER + "\"." : ""));
})();
