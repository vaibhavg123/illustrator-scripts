#target illustrator
/*
  Plan_Graphics_Sorter.jsx   -   ONE script, ONE scan, built for very large vector files
  -----------------------------------------------------------------------------------
  Merges: Convert Dashes V3  +  Hatch  +  Fill Walls  +  Lines

  Three layers are always created:  "Fill"   "Lines"   "Dashed"      (+ "Hatch", "Zero Size", "Zero Stroke" when needed)
  Which cleaning steps run is chosen in the panel (check boxes). Every object is classified ONCE:
    0. ZERO SIZE    unfilled objects with width and height ~0 (stray points)               -> "Zero Size"
       ZERO STROKE  unfilled paths with no stroke / 0 pt stroke (invisible)               -> "Zero Stroke"
    1. DASHED   a) lines that ALREADY have a real dash stroke in the file are moved here as they are
                b) broken "fake dash" pieces are chained and replaced by ONE path with a real
                   dash (3 / 2 pt). The broken originals are kept on the hidden layer
                   "Dashed Segments (original, hidden)".
    2. HATCH    short diagonal strokes in parallel groups + pattern-filled shapes       -> "Hatch"
    3. FILL     every filled-colour graphic (white knock-outs stay put unless INCLUDE_WHITE_FILLS) -> "Fill"
    4. LINES    every remaining stroked, unfilled object                                -> "Lines"
       EVERYTHING ELSE (images, symbols, meshes ... but never text) also goes to "Lines" when selected.
  Nothing is deleted. Guides and clipping masks are never touched.

  SPEED DESIGN
  - one recursive walk of layers / groups (no separate passes per category)
  - cheap tests first: fill flag -> bounds -> only then points / colours (read for short pieces only)
  - clip groups are inspected once per group, not once per item
  - dash matching, hatch detection use spatial grids (no all-pairs loops)
  - layers are unlocked once; items are moved in one batch per layer
  - hold SHIFT to cancel the scan (nothing has been changed until the scan ends)
*/
(function () {
var fromHtmlUi = (typeof $.global.VG_PAYLOAD === "string" && $.global.VG_PAYLOAD.indexOf("_fromHtmlUi") !== -1);

function jsonStr(s) {
    return '"' + String(s || "")
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n") + '"';
}
function makeResult(ok, message, logArr) {
    var parts = [];
    if (logArr && logArr.length) {
        for (var i = 0; i < logArr.length; i++) parts.push(jsonStr(logArr[i]));
    }
    return '{"ok":' + (ok ? 'true' : 'false') +
        ',"message":' + jsonStr(message) +
        ',"error":' + (ok ? '""' : jsonStr(message)) +
        ',"log":[' + parts.join(",") + ']}';
}

if (app.documents.length === 0) {
    if (!fromHtmlUi) alert("Open a document first.");
    return makeResult(false, "Open a document first.", ["No active document found."]);
}

var doc = app.activeDocument;
var T0 = new Date().getTime();

var CFG = {
    // ----- output layers -----
    LAYER_WALLS: "Fill",
    LAYER_HATCH: "Hatch",
    LAYER_LINES: "Lines",
    LAYER_DASH: "Dashed",
    LAYER_ORIG: "Dashed Segments (original, hidden)",
    LAYER_ZERO_SIZE: "Zero Size",
    LAYER_ZERO_STROKE: "Zero Stroke",
    ALWAYS_CREATE_LAYERS: true,   // create Fill / Lines / Dashed even when a category is empty
    MOVE_ORIGINAL_DASHES: true,   // lines that already have a real dash stroke -> "Dashed"
    // ----- switches -----
    DO_DASH: true,             // convert broken dashes to real dashed strokes (panel check box)
    DO_HATCH: true, DO_WALLS: true, DO_LINES: true,
    DO_ZERO_SIZE: true,        // zero-size objects -> "Zero Size"
    DO_ZERO_STROKE: true,      // unfilled paths without a (visible) stroke -> "Zero Stroke"
    DO_OTHER: true,            // every remaining non-text object (images, symbols ...) -> "Lines"
    ZERO_TOL: 0.01,            // pt: width/height below this = zero size
    DRY_RUN: false,            // true = only count, change nothing
    SILENT: false,             // true = no final alert
    PROGRESS: true,            // small progress window (SHIFT cancels the scan)

    // ----- dashes (from Convert Dashes V3) -----
    DASH: 3, GAP: 2,
    MAX_PIECE_LEN: 30,         // longest single dash piece (pt)
    MIN_GAP: 0.3,              // smaller gaps = pieces touching (one dash)
    MAX_GAP: 15,
    TOUCH_TOL: 0.02,
    MIN_COS: 0.7,              // direction continuity (0.7 = ~45 deg)
    MIN_DASHES: 3,
    GAP_REGULARITY: 0.5,
    GAP_REGULAR_FRACTION: 0.6,
    MAX_STROKE_WIDTH: 3,
    MATCH_ROUNDS: 4,
    LATERAL_K: 0.15, LATERAL_BASE: 0.2,
    ALLOW_PAIRS: true, PAIR_TOL: 0.35,
    STRICT_STYLE: false,       // true = pieces must also share stroke cap + join
    PER_LAYER: true,           // pieces are only chained with pieces of the same top-level layer

    // ----- hatch (distances in pt; raise for drawings scaled larger than this one) -----
    HATCH_MAX_LEN: 12, HATCH_MIN_LEN: 0.3,
    AXIS_TOL: 2,               // deg: lines within this of 0/90 are never hatch
    ANGLE_TOL: 3,              // deg: parallel test between neighbours
    NEIGHBOR_DIST: 6,          // pt
    MIN_NEIGHBORS: 2,
    INCLUDE_PATTERN_FILLS: true,

    // ----- walls -----
    INCLUDE_WHITE_FILLS: false
};

var OUT = {};
OUT[CFG.LAYER_WALLS] = 1; OUT[CFG.LAYER_HATCH] = 1; OUT[CFG.LAYER_LINES] = 1; OUT[CFG.LAYER_DASH] = 1; OUT[CFG.LAYER_ORIG] = 1;
OUT[CFG.LAYER_ZERO_SIZE] = 1; OUT[CFG.LAYER_ZERO_STROKE] = 1;
OUT["Fill Walls"] = 1; OUT["Dashed Lines (converted 3-2)"] = 1;      // layer names of earlier versions: never re-scanned

var ST = { scanned: 0, cropped: 0, whiteLeft: 0, fail: 0, skippedGuides: 0,
           chains: 0, chainPieces: 0, closed: 0, pairs: 0, rejIrr: 0, rejShort: 0, rejPair: 0,
           cancelled: false };

// ======================= options chosen in the panel =======================
function readPayload() {
    var g = $.global, cand = [g.VG_PAYLOAD, g.panelPayload, g.vgPayload, g.scriptPayload], i, p;
    for (i = 0; i < cand.length; i++) {
        p = cand[i];
        if (!p) continue;
        if (typeof p === "string") { try { p = eval("(" + p + ")"); } catch (ePay) { continue; } }
        if (p && typeof p === "object") return p;
    }
    return null;
}
var OPTS_NOTE = "";
(function applyPanelOptions() {
    var P = readPayload(), g = P && P.graphic ? P.graphic : null;
    if (!g) { OPTS_NOTE = "No parameter selection received from the panel - using script defaults (all steps on)."; return; }
    function b(v, def) { return (v === true || v === false) ? v : def; }
    function n(v, def) { var x = Number(v); return (v !== null && v !== undefined && v !== "" && isFinite(x) && x > 0) ? x : def; }
    CFG.DO_DASH = b(g.convertBroken, CFG.DO_DASH);
    CFG.MOVE_ORIGINAL_DASHES = b(g.existingDashes, CFG.MOVE_ORIGINAL_DASHES);
    CFG.DO_HATCH = b(g.hatch, CFG.DO_HATCH);
    CFG.DO_WALLS = b(g.fill, CFG.DO_WALLS);
    CFG.INCLUDE_WHITE_FILLS = b(g.whiteFills, CFG.INCLUDE_WHITE_FILLS);
    CFG.DO_ZERO_SIZE = b(g.zeroSize, CFG.DO_ZERO_SIZE);
    CFG.DO_ZERO_STROKE = b(g.zeroStroke, CFG.DO_ZERO_STROKE);
    CFG.DO_LINES = b(g.lines, CFG.DO_LINES);
    CFG.DO_OTHER = b(g.other, CFG.DO_OTHER);
    CFG.DASH = n(g.dash, CFG.DASH);
    CFG.GAP = n(g.gap, CFG.GAP);
})();

// ======================= progress =======================
var win = null, lbl = null, bar = null;
function pInit() {
    if (!CFG.PROGRESS) return;
    try {
        win = new Window("palette", "Plan graphics sorter");
        win.orientation = "column"; win.alignChildren = "fill";
        lbl = win.add("statictext", undefined, "Starting..."); lbl.preferredSize = [420, 20];
        bar = win.add("progressbar", undefined, 0, 100); bar.preferredSize = [420, 10];
        win.add("statictext", undefined, "Hold SHIFT to cancel");
        win.show(); win.update();
    } catch (e0) { win = null; }
}
function pText(t) { if (win) { try { lbl.text = t; win.update(); } catch (e1) {} } }
function pBar(v) { if (win) { try { bar.value = v; } catch (e2) {} } }
function pCancel() { try { return ScriptUI.environment.keyboardState.shiftKey; } catch (e3) { return false; } }
function pClose() { if (win) { try { win.close(); } catch (e4) {} win = null; } }

// ======================= helpers =======================
function dist(a, b) { var dx = a[0] - b[0], dy = a[1] - b[1]; return Math.sqrt(dx * dx + dy * dy); }
function polyLen(pts) { var s = 0, t; for (t = 0; t < pts.length - 1; t++) s += dist(pts[t], pts[t + 1]); return s; }
function outward(pts, atEnd) {
    var n = pts.length, i, a, b;
    if (!atEnd) { b = pts[0]; for (i = 1; i < n && i <= 4; i++) { a = pts[i]; if (dist(a, b) > 1e-6) return [b[0] - a[0], b[1] - a[1]]; } }
    else { b = pts[n - 1]; for (i = n - 2; i >= 0 && i >= n - 5; i--) { a = pts[i]; if (dist(a, b) > 1e-6) return [b[0] - a[0], b[1] - a[1]]; } }
    return null;
}
function colorKey(c) {
    try {
        switch (c.typename) {
            case "RGBColor":  return Math.round(c.red) + "," + Math.round(c.green) + "," + Math.round(c.blue);
            case "GrayColor": return "g" + Math.round(c.gray);
            case "CMYKColor": return Math.round(c.cyan) + "," + Math.round(c.magenta) + "," + Math.round(c.yellow) + "," + Math.round(c.black);
            case "SpotColor": return "spot:" + c.spot.name + ":" + Math.round(c.tint);
            default: return c.typename;
        }
    } catch (e5) { return "?"; }
}
function isWhite(c) {
    try {
        if (c.typename === "CMYKColor") return c.cyan + c.magenta + c.yellow + c.black === 0;
        if (c.typename === "RGBColor") return c.red === 255 && c.green === 255 && c.blue === 255;
        if (c.typename === "GrayColor") return c.gray === 0;
    } catch (e6) {}
    return false;
}
function getLayer(name) {
    try { return doc.layers.getByName(name); } catch (e7) {}
    var l = doc.layers.add(); l.name = name; return l;
}
var LSTATE = [];
function openLayers(layers) {
    for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        LSTATE.push([L, L.locked, L.visible]);
        L.locked = false; L.visible = true;
        if (L.layers.length) openLayers(L.layers);
    }
}
function restoreLayers() {
    for (var i = LSTATE.length - 1; i >= 0; i--) { try { LSTATE[i][0].visible = LSTATE[i][2]; LSTATE[i][0].locked = LSTATE[i][1]; } catch (e8) {} }
}

// ---- clip groups: read the clip box ONCE per group; an item may leave the group only if the clip does not crop it
function clipBoxOf(g) {
    var j, c;
    try {
        for (j = 0; j < g.pathItems.length; j++) { c = g.pathItems[j]; if (c.clipping) return c.geometricBounds; }
        for (j = 0; j < g.compoundPathItems.length; j++) { c = g.compoundPathItems[j]; if (c.pathItems.length && c.pathItems[0].clipping) return c.geometricBounds; }
    } catch (e9) {}
    return null;
}
function inside(gb, cb) { return !(gb[0] < cb[0] - 0.5 || gb[2] > cb[2] + 0.5 || gb[1] > cb[1] + 0.5 || gb[3] < cb[3] - 0.5); }
function clipOK(gb, clips) { for (var i = 0; i < clips.length; i++) if (!inside(gb, clips[i])) return false; return true; }

// ======================= phase 1: ONE scan =======================
var pieces = [], lineItems = [], wallItems = [], hatchItems = [], dashOrigItems = [], zeroSizeItems = [], zeroStrokeItems = [], otherItems = [];
var dupIndex = {};
var wantPieces = CFG.DO_DASH || CFG.DO_HATCH;

function handleFilled(it, fc, ft) {          // shared by paths and compound paths
    if (ft === "PatternColor") { if (CFG.DO_HATCH && CFG.INCLUDE_PATTERN_FILLS) hatchItems.push(it); return; }
    if (!CFG.DO_WALLS) return;
    if (!CFG.INCLUDE_WHITE_FILLS && isWhite(fc)) { ST.whiteLeft++; return; }
    wallItems.push(it);
}
function handlePath(it, lkey, clips) {
    var gb = null;
    try {
        if (it.filled) {
            var fc = it.fillColor, ft = fc.typename;
            if (ft !== "NoColor") {
                if (!(CFG.DO_WALLS || CFG.DO_HATCH)) return;
                if (clips.length) { gb = it.geometricBounds; if (it.clipping || !clipOK(gb, clips)) { ST.cropped++; return; } }
                handleFilled(it, fc, ft);
                return;
            }
        }
        var strokedNow = it.stroked;
        if (!strokedNow) {                                          // unfilled AND unstroked: invisible object
            if (!(CFG.DO_ZERO_STROKE || CFG.DO_ZERO_SIZE)) return;
            gb = it.geometricBounds;
            if (clips.length && (it.clipping || !clipOK(gb, clips))) { ST.cropped++; return; }
            if (CFG.DO_ZERO_SIZE && Math.abs(gb[2] - gb[0]) < CFG.ZERO_TOL && Math.abs(gb[1] - gb[3]) < CFG.ZERO_TOL) zeroSizeItems.push(it);
            else if (CFG.DO_ZERO_STROKE) zeroStrokeItems.push(it);
            return;
        }
        if (!(CFG.DO_LINES || wantPieces || CFG.MOVE_ORIGINAL_DASHES || CFG.DO_ZERO_SIZE || CFG.DO_ZERO_STROKE)) return;
        gb = it.geometricBounds;
        if (clips.length && (it.clipping || !clipOK(gb, clips))) { ST.cropped++; return; }
        if (CFG.DO_ZERO_SIZE && Math.abs(gb[2] - gb[0]) < CFG.ZERO_TOL && Math.abs(gb[1] - gb[3]) < CFG.ZERO_TOL) { zeroSizeItems.push(it); return; }
        if (CFG.DO_ZERO_STROKE && it.strokeWidth === 0) { zeroStrokeItems.push(it); return; }
        var sd = it.strokeDashes;                                   // checked for EVERY stroked path, long ones too
        if (sd && sd.length) {                                      // already a real dash stroke in the file
            if (CFG.MOVE_ORIGINAL_DASHES) dashOrigItems.push(it); else if (CFG.DO_LINES) lineItems.push(it);
            return;
        }
        var w = gb[2] - gb[0], h = gb[1] - gb[3];
        if (w < 0) w = -w; if (h < 0) h = -h;
        if (!wantPieces || w > CFG.MAX_PIECE_LEN || h > CFG.MAX_PIECE_LEN) { lineItems.push(it); return; }
        if (it.closed || it.strokeWidth > CFG.MAX_STROKE_WIDTH) { lineItems.push(it); return; }
        var pp = it.pathPoints, np0 = pp.length;
        if (np0 < 2) { lineItems.push(it); return; }
        var pts = [], q;
        for (q = 0; q < np0; q++) pts.push(pp[q].anchor);
        var len = polyLen(pts);
        if (len > CFG.MAX_PIECE_LEN || len < 0.05) { lineItems.push(it); return; }
        var ta = outward(pts, false), tb = outward(pts, true);
        if (!ta || !tb) { lineItems.push(it); return; }
        var key = (CFG.PER_LAYER ? lkey + "|" : "") + colorKey(it.strokeColor) + "|" + Math.round(it.strokeWidth * 100) + (CFG.STRICT_STYLE ? "|" + it.strokeCap + "|" + it.strokeJoin : "");
        var fa = Math.round(pts[0][0] * 20) + "," + Math.round(pts[0][1] * 20), fb = Math.round(pts[np0 - 1][0] * 20) + "," + Math.round(pts[np0 - 1][1] * 20);
        var dupKey = key + "|" + np0 + "|" + (fa < fb ? fa + ";" + fb : fb + ";" + fa);
        if (dupIndex[dupKey]) { dupIndex[dupKey].dups.push(it); return; }       // identical copy on top = same dash
        var straight = (np0 === 2) && dist(pp[0].rightDirection, pts[0]) < 1e-4 && dist(pp[1].leftDirection, pts[1]) < 1e-4;
        var pc = { it: it, dups: [], pts: pts, len: len, key: key, claimed: false, straight: straight,
                   end: [[pts[0][0], pts[0][1]], [pts[np0 - 1][0], pts[np0 - 1][1]]], tan: [ta, tb] };
        pieces.push(pc); dupIndex[dupKey] = pc;
    } catch (eP) {}
}
function handleCompound(it, clips) {
    try {
        var f = it.pathItems[0], gb;
        if (f.filled && f.fillColor.typename !== "NoColor") {
            if (!(CFG.DO_WALLS || CFG.DO_HATCH)) return;
            if (clips.length) { gb = it.geometricBounds; if (f.clipping || !clipOK(gb, clips)) { ST.cropped++; return; } }
            handleFilled(it, f.fillColor, f.fillColor.typename);
        } else if (f.stroked && (CFG.DO_LINES || CFG.MOVE_ORIGINAL_DASHES)) {
            if (clips.length) { gb = it.geometricBounds; if (f.clipping || !clipOK(gb, clips)) { ST.cropped++; return; } }
            var sdc = f.strokeDashes;
            if (sdc && sdc.length) { if (CFG.MOVE_ORIGINAL_DASHES) dashOrigItems.push(it); else if (CFG.DO_LINES) lineItems.push(it); }
            else if (CFG.DO_LINES) lineItems.push(it);
        }
    } catch (eC) {}
}
function handleOther(it, clips) {               // images, symbols, meshes, plug-in items ... (never text)
    try {
        if (clips.length && !clipOK(it.geometricBounds, clips)) { ST.cropped++; return; }
        otherItems.push(it);
    } catch (eO) {}
}
function scanContainer(c, lkey, clips) {
    var pi = c.pageItems, n = pi.length, k, it, t;
    for (k = 0; k < n; k++) {
        if ((++ST.scanned & 511) === 0) { pText("Scanning: " + ST.scanned + " objects"); if (pCancel()) { ST.cancelled = true; return; } }
        it = pi[k]; t = it.typename;
        if (t === "PathItem") handlePath(it, lkey, clips);
        else if (t === "GroupItem") {
            if (it.clipped) {
                var cb = clipBoxOf(it);
                if (!cb) continue;                                   // unknown clip shape: leave the group alone
                scanContainer(it, lkey, clips.concat([cb]));
            } else scanContainer(it, lkey, clips);
            if (ST.cancelled) return;
        } else if (t === "CompoundPathItem") handleCompound(it, clips);
        else if (CFG.DO_OTHER && t !== "TextFrame" && t !== "LegacyTextItem") handleOther(it, clips);
    }
    if (c.typename === "Layer") {
        var sl = c.layers, m;
        for (m = 0; m < sl.length; m++) { if (!OUT[sl[m].name]) { scanContainer(sl[m], lkey, clips); if (ST.cancelled) return; } }
    }
}

// ======================= phase 2: dash chains (V3 algorithm) =======================
function detectChains() {
    var chains = [], pending = [], i, ee;
    var G = Math.max(CFG.MAX_GAP, 4), grid = {};
    for (i = 0; i < pieces.length; i++) for (ee = 0; ee < 2; ee++) {
        var gk = Math.floor(pieces[i].end[ee][0] / G) + "," + Math.floor(pieces[i].end[ee][1] / G);
        (grid[gk] = grid[gk] || []).push({ i: i, e: ee });
    }
    // ---- endpoint matching, several rounds of mutual-best partners
    var links = {}, round;
    for (round = 0; round < CFG.MATCH_ROUNDS; round++) {
        var best = {}, added = 0, A, ea;
        for (i = 0; i < pieces.length; i++) {
            if ((i & 4095) === 4095 && pCancel()) { ST.cancelled = true; return chains; }
            A = pieces[i];
            for (ea = 0; ea < 2; ea++) {
                if (links[i + ":" + ea]) continue;
                var pa = A.end[ea], ta2 = A.tan[ea], tal = Math.sqrt(ta2[0] * ta2[0] + ta2[1] * ta2[1]);
                var bs = null, dx, dy, cx = Math.floor(pa[0] / G), cy = Math.floor(pa[1] / G);
                for (dx = -1; dx <= 1; dx++) for (dy = -1; dy <= 1; dy++) {
                    var lst = grid[(cx + dx) + "," + (cy + dy)]; if (!lst) continue;
                    for (var m = 0; m < lst.length; m++) {
                        var c = lst[m];
                        if (c.i === i && c.e === ea) continue;
                        if (links[c.i + ":" + c.e]) continue;
                        var B = pieces[c.i];
                        if (B.key !== A.key) continue;
                        var pb = B.end[c.e], d = dist(pa, pb);
                        if (d > CFG.MAX_GAP) continue;
                        var tb2 = B.tan[c.e], tbl = Math.sqrt(tb2[0] * tb2[0] + tb2[1] * tb2[1]);
                        var cos = -(ta2[0] * tb2[0] + ta2[1] * tb2[1]) / (tal * tbl), lat = 0;
                        if (d > CFG.TOUCH_TOL) {
                            if (cos < CFG.MIN_COS) continue;
                            var gx = pb[0] - pa[0], gy = pb[1] - pa[1];
                            if ((ta2[0] * gx + ta2[1] * gy) / (tal * d) < CFG.MIN_COS) continue;
                            if (-(tb2[0] * gx + tb2[1] * gy) / (tbl * d) < CFG.MIN_COS) continue;
                            if (A.straight && B.straight) {            // both straight: they must lie on one line
                                var latA = Math.abs(ta2[0] * gy - ta2[1] * gx) / tal, latB = Math.abs(tb2[0] * gy - tb2[1] * gx) / tbl;
                                if (latA > CFG.LATERAL_K * d + CFG.LATERAL_BASE || latB > CFG.LATERAL_K * d + CFG.LATERAL_BASE) continue;
                                lat = latA + latB;
                            }
                        } else if (cos < 0.3) { continue; }
                        var score = d + (1 - cos) * 2 + lat * 3;
                        if (!bs || score < bs.score) bs = { score: score, j: c.i, e2: c.e };
                    }
                }
                if (bs) best[i + ":" + ea] = bs;
            }
        }
        var bk;
        for (bk in best) {
            var bb = best[bk], parts = bk.split(":"), ii = parseInt(parts[0], 10), e3 = parseInt(parts[1], 10);
            var back = best[bb.j + ":" + bb.e2];
            if (back && back.j === ii && back.e2 === e3 && !links[bk] && !links[bb.j + ":" + bb.e2]) {
                links[bk] = { j: bb.j, e2: bb.e2 };
                links[bb.j + ":" + bb.e2] = { j: ii, e2: e3 };
                added++;
            }
        }
        if (!added) break;
    }
    // ---- walk the links into chains
    var visited = {};
    for (i = 0; i < pieces.length; i++) {
        if (visited[i]) continue;
        visited[i] = true;
        var chain = [[i, 0]], closed = false, cur = i + ":1", lk, z;
        while ((lk = links[cur])) {
            if (lk.j === i) { closed = true; break; }
            if (visited[lk.j]) break;
            visited[lk.j] = true; chain.push([lk.j, lk.e2]); cur = lk.j + ":" + (1 - lk.e2);
        }
        cur = i + ":0";
        while ((lk = links[cur])) {
            if (lk.j === i) { closed = true; break; }
            if (visited[lk.j]) break;
            visited[lk.j] = true; chain.unshift([lk.j, 1 - lk.e2]); cur = lk.j + ":" + (1 - lk.e2);
        }
        if (chain.length < 2) continue;
        var gaps = [];
        for (z = 1; z < chain.length; z++) {
            var ea0 = pieces[chain[z - 1][0]].end[1 - chain[z - 1][1]], eb0 = pieces[chain[z][0]].end[chain[z][1]];
            var gd = dist(ea0, eb0); if (gd >= CFG.MIN_GAP) gaps.push(gd);
        }
        if (closed) {
            var ec = pieces[chain[chain.length - 1][0]].end[1 - chain[chain.length - 1][1]], es = pieces[chain[0][0]].end[chain[0][1]];
            var gc = dist(ec, es); if (gc >= CFG.MIN_GAP) gaps.push(gc);
        }
        var plens = [];
        for (z = 0; z < chain.length; z++) plens.push(pieces[chain[z][0]].len);
        plens.sort(function (a, b3) { return a - b3; });
        var medLen = plens[Math.floor(plens.length / 2)];
        if (gaps.length === 1 && chain.length === 2 && !closed) {            // a run of only 2 dashes: decide later
            if (CFG.ALLOW_PAIRS) pending.push({ list: chain, closed: false, dash: medLen, gap: gaps[0] }); else ST.rejShort++;
            continue;
        }
        if (gaps.length < 2 || gaps.length + 1 < CFG.MIN_DASHES) { ST.rejShort++; continue; }
        var sorted = gaps.slice(0).sort(function (a, b3) { return a - b3; });
        var median = sorted[Math.floor(sorted.length / 2)], okCount = 0;
        for (z = 0; z < gaps.length; z++) { if (Math.abs(gaps[z] - median) <= CFG.GAP_REGULARITY * median + 0.3) okCount++; }
        if (okCount < CFG.GAP_REGULAR_FRACTION * gaps.length) { ST.rejIrr++; continue; }
        chains.push({ list: chain, closed: closed, dash: medLen, gap: median });
    }
    // ---- 2-dash runs only when they copy the pattern of a confirmed line
    for (i = 0; i < pending.length; i++) {
        var pd = pending[i], okp = false, w2;
        for (w2 = 0; w2 < chains.length && !okp; w2++) {
            var ref2 = chains[w2];
            if (Math.abs(pd.dash - ref2.dash) <= CFG.PAIR_TOL * ref2.dash + 0.2 && Math.abs(pd.gap - ref2.gap) <= CFG.PAIR_TOL * ref2.gap + 0.2) okp = true;
        }
        if (okp && Math.abs(pieces[pd.list[0][0]].len - pieces[pd.list[1][0]].len) <= 0.5 * pd.dash + 0.2) { chains.push(pd); ST.pairs++; } else ST.rejPair++;
    }
    return chains;
}
function buildDashed(chains, dst, orig) {
    var ci, cj, z, tb0 = new Date().getTime();
    for (ci = 0; ci < chains.length; ci++) {
        if ((ci & 63) === 0) { pText("Converting dashes: " + ci + " / " + chains.length); pBar(100 * ci / chains.length); if (pCancel()) { ST.cancelled = true; return; } }
        var ch = chains[ci], ref = pieces[ch.list[0][0]].it;
        try {
            var all = [];
            for (cj = 0; cj < ch.list.length; cj++) {
                var pc = pieces[ch.list[cj][0]], rev = (ch.list[cj][1] === 1);
                var ppx = pc.it.pathPoints, cnt = ppx.length, arr = [];
                for (z = 0; z < cnt; z++) { var ptx = ppx[z]; arr.push({ a: ptx.anchor, l: ptx.leftDirection, r: ptx.rightDirection }); }
                if (rev) { arr.reverse(); for (z = 0; z < arr.length; z++) { var tmp = arr[z].l; arr[z].l = arr[z].r; arr[z].r = tmp; } }
                for (z = 0; z < arr.length; z++) {
                    if (z === 0 && all.length && dist(all[all.length - 1].a, arr[0].a) <= CFG.TOUCH_TOL) { all[all.length - 1].r = arr[0].r; }
                    else { all.push(arr[z]); }
                }
            }
            if (ch.closed && all.length > 2 && dist(all[all.length - 1].a, all[0].a) <= CFG.TOUCH_TOL) { all[0].l = all[all.length - 1].l; all.pop(); }
            var np = dst.pathItems.add();
            for (z = 0; z < all.length; z++) {
                var npt = np.pathPoints.add();
                npt.anchor = all[z].a; npt.leftDirection = all[z].l; npt.rightDirection = all[z].r;
            }
            np.closed = ch.closed;
            np.filled = false; np.stroked = true;
            np.strokeColor = ref.strokeColor; np.strokeWidth = ref.strokeWidth;
            try { np.strokeCap = ref.strokeCap; } catch (ea1) {}
            try { np.strokeJoin = ref.strokeJoin; } catch (ea2) {}
            try { np.strokeMiterLimit = ref.strokeMiterLimit; } catch (ea3) {}
            try { np.opacity = ref.opacity; } catch (ea4) {}
            np.strokeDashes = [CFG.DASH, CFG.GAP];
            for (cj = 0; cj < ch.list.length; cj++) {
                var pcs = pieces[ch.list[cj][0]], mv = [pcs.it], dd;
                for (dd = 0; dd < pcs.dups.length; dd++) mv.push(pcs.dups[dd]);
                pcs.claimed = true;
                for (dd = 0; dd < mv.length; dd++) {
                    var oi = mv[dd];
                    try { oi.move(orig, ElementPlacement.PLACEATBEGINNING); }
                    catch (em) { try { var lk0 = oi.locked; oi.locked = false; oi.move(orig, ElementPlacement.PLACEATBEGINNING); oi.locked = lk0; } catch (em2) { ST.fail++; } }
                }
                ST.chainPieces += mv.length;
            }
            ST.chains++; if (ch.closed) ST.closed++;
        } catch (eChain) { ST.fail++; }
    }
}

// ======================= phase 3: hatch among the pieces that are not dashes =======================
function detectHatch() {
    var cand = [], i, c, flagged = [];
    for (i = 0; i < pieces.length; i++) {
        var p = pieces[i];
        if (p.claimed || p.pts.length !== 2) continue;
        if (p.len > CFG.HATCH_MAX_LEN || p.len < CFG.HATCH_MIN_LEN) continue;
        var dx = p.pts[1][0] - p.pts[0][0], dy = p.pts[1][1] - p.pts[0][1];
        var ang = Math.atan2(dy, dx) * 180 / Math.PI; ang = ((ang % 180) + 180) % 180;
        if (Math.min(ang, Math.abs(90 - ang), 180 - ang) < CFG.AXIS_TOL) continue;
        cand.push({ p: p, x: (p.pts[0][0] + p.pts[1][0]) / 2, y: (p.pts[0][1] + p.pts[1][1]) / 2, a: ang });
    }
    var cs = CFG.NEIGHBOR_DIST, grid = {}, d2 = cs * cs;
    for (i = 0; i < cand.length; i++) {
        c = cand[i]; c.cx = Math.floor(c.x / cs); c.cy = Math.floor(c.y / cs);
        var key = c.cx + "," + c.cy; (grid[key] || (grid[key] = [])).push(c);
    }
    for (i = 0; i < cand.length; i++) {
        c = cand[i]; var cnt = 0, gx, gy, q;
        for (gx = -1; gx <= 1 && cnt < CFG.MIN_NEIGHBORS; gx++) for (gy = -1; gy <= 1 && cnt < CFG.MIN_NEIGHBORS; gy++) {
            var cell = grid[(c.cx + gx) + "," + (c.cy + gy)]; if (!cell) continue;
            for (q = 0; q < cell.length; q++) {
                var o = cell[q]; if (o === c) continue;
                var da = Math.abs(o.a - c.a); da = Math.min(da, 180 - da);
                if (da > CFG.ANGLE_TOL) continue;
                var ex = o.x - c.x, ey = o.y - c.y;
                if (ex * ex + ey * ey <= d2) cnt++;
            }
        }
        if (cnt >= CFG.MIN_NEIGHBORS) flagged.push(c.p);
    }
    return flagged;
}

// ======================= moving =======================
function moveBatch(arr, layer, label) {
    var res = { ok: 0, bad: 0 }, i, j, it, lk, paths, tot = arr.length;
    for (i = 0; i < tot; i++) {
        if ((i & 1023) === 1023) { pText("Moving to " + label + ": " + i + " / " + tot); pBar(100 * i / tot); }
        it = arr[i];
        try { if (it.guides) { ST.skippedGuides++; continue; } } catch (eg) {}
        try {
            lk = it.locked;
            it.locked = false;
            it.move(layer, ElementPlacement.PLACEATEND);
            if (label === "Dashed") {          // existing dashed lines get the panel dash / gap
                paths = (it.typename === "CompoundPathItem") ? it.pathItems : [it];
                for (j = 0; j < paths.length; j++) paths[j].strokeDashes = [CFG.DASH, CFG.GAP];
            }
            it.locked = lk;
            res.ok++;
        } catch (e10) { res.bad++; }
    }
    return res;
}

// ======================= run =======================
var panelGfx = (readPayload() || {}).graphic || {};
if ((CFG.DO_DASH || CFG.MOVE_ORIGINAL_DASHES) && !(Number(panelGfx.dash) > 0 && Number(panelGfx.gap) > 0)) {
    var dashMsg = "Enter a dash and gap value greater than 0 in the panel.";
    if (!fromHtmlUi) alert(dashMsg);
    return makeResult(false, dashMsg, [dashMsg]);
}

// ======================= run =======================
var T1, T2, T3, T4;
if (!(CFG.DO_DASH || CFG.MOVE_ORIGINAL_DASHES || CFG.DO_HATCH || CFG.DO_WALLS || CFG.DO_ZERO_SIZE || CFG.DO_ZERO_STROKE || CFG.DO_LINES || CFG.DO_OTHER)) {
    var noneMsg = "No cleaning parameters selected - tick at least one box in the panel (Clean parameters).";
    if (!fromHtmlUi) alert(noneMsg);
    return makeResult(false, noneMsg, [noneMsg]);
}
try {
    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    pInit();
    openLayers(doc.layers);

    // ---- scan
    T1 = new Date().getTime();
    var li;
    for (li = 0; li < doc.layers.length && !ST.cancelled; li++) {
        var L0 = doc.layers[li];
        if (OUT[L0.name]) continue;
        scanContainer(L0, "L" + li, []);
    }
    T2 = new Date().getTime();

    // ---- classify (no document changes yet)
    var chains = [], hatchPieces = [], dashPieceCount = 0, i2, p2;
    if (!ST.cancelled && CFG.DO_DASH && pieces.length) { pText("Matching dashes: " + pieces.length + " pieces"); chains = detectChains(); }
    if (!ST.cancelled && CFG.DO_HATCH) {
        // pieces that will become dashes are excluded: mark them provisionally
        var provisional = [], c2, z2;
        for (c2 = 0; c2 < chains.length; c2++) for (z2 = 0; z2 < chains[c2].list.length; z2++) { p2 = pieces[chains[c2].list[z2][0]]; if (!p2.claimed) { p2.claimed = true; provisional.push(p2); } }
        pText("Detecting hatch");
        hatchPieces = detectHatch();
        for (i2 = 0; i2 < provisional.length; i2++) provisional[i2].claimed = false;
    }
    T3 = new Date().getTime();

    var hatchList = hatchItems.slice(0), hatchSet = [];
    for (i2 = 0; i2 < hatchPieces.length; i2++) { hatchPieces[i2].cls = "hatch"; hatchList.push(hatchPieces[i2].it); var dd0; for (dd0 = 0; dd0 < hatchPieces[i2].dups.length; dd0++) hatchList.push(hatchPieces[i2].dups[dd0]); }
    // chained pieces (to be claimed in the build step) are not lines either
    var inChain = {}, ch3, z3;
    for (ch3 = 0; ch3 < chains.length; ch3++) for (z3 = 0; z3 < chains[ch3].list.length; z3++) inChain[chains[ch3].list[z3][0]] = true;
    var lineList = CFG.DO_LINES ? lineItems.slice(0) : [], idx;
    var dashOrigList = CFG.MOVE_ORIGINAL_DASHES ? dashOrigItems : [];
    var zeroSizeList = CFG.DO_ZERO_SIZE ? zeroSizeItems : [], zeroStrokeList = CFG.DO_ZERO_STROKE ? zeroStrokeItems : [], otherList = CFG.DO_OTHER ? otherItems : [];
    if (CFG.DO_LINES) {
        for (idx = 0; idx < pieces.length; idx++) {
            if (inChain[idx] || pieces[idx].cls === "hatch") continue;
            lineList.push(pieces[idx].it);
            for (var dd1 = 0; dd1 < pieces[idx].dups.length; dd1++) lineList.push(pieces[idx].dups[dd1]);
        }
    }

    // ---- apply
    var rW = { ok: 0, bad: 0 }, rH = { ok: 0, bad: 0 }, rL = { ok: 0, bad: 0 }, rD = { ok: 0, bad: 0 }, rZ = { ok: 0, bad: 0 }, rS = { ok: 0, bad: 0 }, rO = { ok: 0, bad: 0 };
    if (!ST.cancelled) {
        if (CFG.DRY_RUN) {
            rW.ok = wallItems.length; rH.ok = hatchList.length; rL.ok = lineList.length; rD.ok = dashOrigList.length; rZ.ok = zeroSizeList.length; rS.ok = zeroStrokeList.length; rO.ok = otherList.length; ST.chains = chains.length;
            for (ch3 = 0; ch3 < chains.length; ch3++) ST.chainPieces += chains[ch3].list.length;
        } else {
            var origL = null, hatchL = null, linesL = null, dashL = null, wallsL = null;
            if (chains.length) origL = getLayer(CFG.LAYER_ORIG);          // creation order = stacking order (last = on top)
            if (hatchList.length) hatchL = getLayer(CFG.LAYER_HATCH);
            if (lineList.length || (CFG.ALWAYS_CREATE_LAYERS && CFG.DO_LINES)) linesL = getLayer(CFG.LAYER_LINES);
            if (chains.length || dashOrigList.length || (CFG.ALWAYS_CREATE_LAYERS && (CFG.DO_DASH || CFG.MOVE_ORIGINAL_DASHES))) dashL = getLayer(CFG.LAYER_DASH);
            var zeroStrokeL = null, zeroSizeL = null;
            if (zeroStrokeList.length) zeroStrokeL = getLayer(CFG.LAYER_ZERO_STROKE);
            if (zeroSizeList.length) zeroSizeL = getLayer(CFG.LAYER_ZERO_SIZE);
            if (otherList.length && !linesL) linesL = getLayer(CFG.LAYER_LINES);
            if (wallItems.length || (CFG.ALWAYS_CREATE_LAYERS && CFG.DO_WALLS)) { wallsL = getLayer(CFG.LAYER_WALLS); try { wallsL.zOrder(ZOrderMethod.SENDTOBACK); } catch (ez) {} }
            // junk layers at the very bottom (below Fill)
            try { if (zeroStrokeL) zeroStrokeL.zOrder(ZOrderMethod.SENDTOBACK); if (zeroSizeL) zeroSizeL.zOrder(ZOrderMethod.SENDTOBACK); } catch (ez2) {}
            if (chains.length) { buildDashed(chains, dashL, origL); try { origL.visible = false; } catch (ev) {} }
            if (!ST.cancelled) {
                if (wallsL) rW = moveBatch(wallItems, wallsL, "Fill Walls");
                if (hatchL) rH = moveBatch(hatchList, hatchL, "Hatch");
                if (linesL) rL = moveBatch(lineList, linesL, "Lines");
                if (dashL && dashOrigList.length) rD = moveBatch(dashOrigList, dashL, "Dashed");
                if (linesL && otherList.length) rO = moveBatch(otherList, linesL, "Lines (other objects)");
                if (zeroStrokeL) rS = moveBatch(zeroStrokeList, zeroStrokeL, "Zero Stroke");
                if (zeroSizeL) rZ = moveBatch(zeroSizeList, zeroSizeL, "Zero Size");
            }
        }
    }
    T4 = new Date().getTime();
    pClose();
    app.userInteractionLevel = oldUI;
    restoreLayers();
    try { app.redraw(); } catch (er) {}

    var msg = [];
    msg.push((ST.cancelled ? "CANCELLED - " : "") + (CFG.DRY_RUN ? "DRY RUN - nothing changed.\n" : "") + "Objects scanned: " + ST.scanned + "   (short stroke pieces: " + pieces.length + ")");
    if (CFG.DO_DASH) msg.push("Dashed lines: " + ST.chains + " created from " + ST.chainPieces + " broken pieces (" + ST.closed + " closed, " + ST.pairs + " from 2-dash runs)" +
        "\n  Not converted: " + ST.rejIrr + " irregular, " + ST.rejShort + " too short, " + ST.rejPair + " unmatched 2-dash runs" +
        (CFG.DRY_RUN ? "" : "\n  New dashed lines on \"" + CFG.LAYER_DASH + "\", broken originals kept on hidden layer \"" + CFG.LAYER_ORIG + "\""));
    if (CFG.MOVE_ORIGINAL_DASHES) msg.push("Existing dash strokes: " + rD.ok + " -> \"" + CFG.LAYER_DASH + "\"" + (rD.bad ? "  [failed " + rD.bad + "]" : ""));
    if (CFG.DO_HATCH) msg.push("Hatch: " + rH.ok + " -> \"" + CFG.LAYER_HATCH + "\"" + (rH.bad ? "  [failed " + rH.bad + "]" : ""));
    if (CFG.DO_WALLS) msg.push("Fill walls: " + rW.ok + " -> \"" + CFG.LAYER_WALLS + "\"" + (rW.bad ? "  [failed " + rW.bad + "]" : "") + (ST.whiteLeft ? "\n  White fills left in place: " + ST.whiteLeft : ""));
    if (CFG.DO_OTHER) msg.push("Other objects (images, symbols ...): " + rO.ok + " -> \"" + CFG.LAYER_LINES + "\"" + (rO.bad ? "  [failed " + rO.bad + "]" : ""));
    if (CFG.DO_ZERO_STROKE) msg.push("Zero-stroke / invisible paths: " + rS.ok + " -> \"" + CFG.LAYER_ZERO_STROKE + "\"" + (rS.bad ? "  [failed " + rS.bad + "]" : ""));
    if (CFG.DO_ZERO_SIZE) msg.push("Zero-size objects: " + rZ.ok + " -> \"" + CFG.LAYER_ZERO_SIZE + "\"" + (rZ.bad ? "  [failed " + rZ.bad + "]" : ""));
    if (OPTS_NOTE) msg.push(OPTS_NOTE);
    if (CFG.DO_LINES) msg.push("Lines: " + rL.ok + " -> \"" + CFG.LAYER_LINES + "\"" + (rL.bad ? "  [failed " + rL.bad + "]" : ""));
    if (ST.cropped || ST.skippedGuides || ST.fail) msg.push("Skipped: " + ST.cropped + " cropped by a clip, " + ST.skippedGuides + " guides" + (ST.fail ? ", " + ST.fail + " could not be processed" : ""));
    msg.push("Time: " + ((T4 - T0) / 1000).toFixed(2) + " s   (scan " + ((T2 - T1) / 1000).toFixed(2) + "  detect " + ((T3 - T2) / 1000).toFixed(2) + "  apply " + ((T4 - T3) / 1000).toFixed(2) + ")");
    $.writeln(msg.join("\n"));
    if (!CFG.SILENT && !fromHtmlUi) alert(msg.join("\n\n"));

    var summary = (ST.cancelled ? "Cancelled. " : "") +
        "Scanned " + ST.scanned + " objects | Dashes: " + ST.chains +
        (CFG.MOVE_ORIGINAL_DASHES ? " (+" + rD.ok + " existing)" : "") +
        ", Hatch: " + rH.ok + ", Fill: " + rW.ok + ", Lines: " + rL.ok + (CFG.DO_OTHER ? " (+" + rO.ok + " other)" : "") +
        (CFG.DO_ZERO_STROKE || CFG.DO_ZERO_SIZE ? ", Zero stroke: " + rS.ok + ", Zero size: " + rZ.ok : "") +
        " (" + ((T4 - T0) / 1000).toFixed(2) + "s)";
    return makeResult(!ST.cancelled, summary, msg);
} catch (eFatal) {
    pClose();
    try { app.userInteractionLevel = oldUI; } catch (e12) {}
    restoreLayers();
    var errMsg = "Plan_Graphics_Sorter stopped: " + eFatal + (eFatal.line ? " (line " + eFatal.line + ")" : "");
    if (!fromHtmlUi) alert(errMsg);
    return makeResult(false, errMsg, [errMsg]);
}
})();
