#target illustrator
/*
  convert_dash.jsx (Panel-compatible)
  Converts fake dashed lines (short open pieces) into real dashed strokes
  and returns JSON summary instead of blocking alert()/confirm() popups.
*/
var __VG_RESULT__ = (function () {
    function toJson(obj) {
        if (typeof JSON !== "undefined" && JSON && typeof JSON.stringify === "function") {
            return JSON.stringify(obj);
        }
        function esc(s) {
            return String(s)
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"')
                .replace(/\r/g, "\\r")
                .replace(/\n/g, "\\n");
        }
        if (obj === null || obj === undefined) return "null";
        if (typeof obj === "boolean" || typeof obj === "number") return String(obj);
        if (typeof obj === "string") return '"' + esc(obj) + '"';
        if (obj instanceof Array) {
            var arr = [];
            for (var i = 0; i < obj.length; i++) arr.push(toJson(obj[i]));
            return "[" + arr.join(",") + "]";
        }
        if (typeof obj === "object") {
            var pairs = [];
            for (var k in obj) {
                if (obj.hasOwnProperty(k) && typeof obj[k] !== "function") {
                    pairs.push('"' + esc(k) + '":' + toJson(obj[k]));
                }
            }
            return "{" + pairs.join(",") + "}";
        }
        return "null";
    }

    var payload = {};
    try {
        if (typeof __VG_PAYLOAD__ !== "undefined" && __VG_PAYLOAD__) {
            payload = (typeof __VG_PAYLOAD__ === "string") ? eval("(" + __VG_PAYLOAD__ + ")") : __VG_PAYLOAD__;
        } else if (typeof arguments !== "undefined" && arguments.length > 0 && arguments[0]) {
            payload = (typeof arguments[0] === "string") ? eval("(" + arguments[0] + ")") : arguments[0];
        }
    } catch (e) {}

    if (app.documents.length === 0) {
        return toJson({ ok: false, error: "Open the file first." });
    }
    var doc = app.activeDocument;

    var CFG = {
        DASH: 3,
        GAP: 2,
        SOURCE_PREFIXES: [
            "PLAN - Dashed Lines (broken segments)",
            "PLAN - Interior Linework (thin)",
            "PLAN - Medium Lines",
            "MARKUP - Option Colors"
        ],
        MAX_PIECE_LEN: 15,
        MIN_GAP: 0.3,
        MAX_GAP: 15,
        TOUCH_TOL: 0.02,
        MIN_COS: 0.7,
        MIN_DASHES: 3,
        GAP_REGULARITY: 0.4,
        GAP_REGULAR_FRACTION: 0.7,
        MAX_STROKE_WIDTH: 3,
        FALLBACK_ALL_LAYERS: (typeof payload.processAllLayers === "boolean") ? payload.processAllLayers : true
    };
    var NAME_NEW  = "Dashed Lines (converted 3-2)";
    var NAME_ORIG = "Dashed Segments (original, hidden)";
    var HID_SUFFIX = " (from hidden layer)";

    var win = null, lbl = null, bar = null;
    function pInit() {
        try {
            win = new Window("palette", "Convert dashes");
            win.orientation = "column"; win.alignChildren = "fill";
            lbl = win.add("statictext", undefined, "Starting..."); lbl.preferredSize = [460, 20];
            bar = win.add("progressbar", undefined, 0, 100); bar.preferredSize = [460, 12];
            win.add("statictext", undefined, "Hold SHIFT to cancel");
            win.show(); win.update();
        } catch (e) { win = null; }
    }
    function pSet(txt, done, total, t0) {
        if (!win) return;
        try {
            var el = (new Date().getTime() - t0) / 1000, eta = done > 0 ? el * (total - done) / done : 0;
            lbl.text = txt + ": " + done + " / " + total + "  (" + Math.round(el) + "s, ~" + Math.round(eta) + "s left)";
            bar.value = total > 0 ? 100 * done / total : 0; win.update();
        } catch (e) {}
    }
    function pText(t) { if (win) { try { lbl.text = t; win.update(); } catch (e) {} } }
    function pCancel() { try { return ScriptUI.environment.keyboardState.shiftKey; } catch (e) { return false; } }
    function pClose() { if (win) { try { win.close(); } catch (e) {} win = null; } }

    function colorKey(c) {
        try {
            switch (c.typename) {
                case "RGBColor":  return Math.round(c.red) + "," + Math.round(c.green) + "," + Math.round(c.blue);
                case "GrayColor": return "g" + Math.round(c.gray);
                case "CMYKColor": return Math.round(c.cyan) + "," + Math.round(c.magenta) + "," + Math.round(c.yellow) + "," + Math.round(c.black);
                case "SpotColor": return "spot:" + c.spot.name + ":" + Math.round(c.tint);
                default: return c.typename;
            }
        } catch (e) { return "?"; }
    }
    function dist(a, b) { var dx = a[0] - b[0], dy = a[1] - b[1]; return Math.sqrt(dx * dx + dy * dy); }
    function polyLen(pts) { var s = 0; for (var t = 0; t < pts.length - 1; t++) s += dist(pts[t], pts[t + 1]); return s; }
    function outward(pts, atEnd) {
        var n = pts.length, i, a, b;
        if (!atEnd) { b = pts[0]; for (i = 1; i < n && i <= 4; i++) { a = pts[i]; if (dist(a, b) > 1e-6) return [b[0] - a[0], b[1] - a[1]]; } }
        else { b = pts[n - 1]; for (i = n - 2; i >= 0 && i >= n - 5; i--) { a = pts[i]; if (dist(a, b) > 1e-6) return [b[0] - a[0], b[1] - a[1]]; } }
        return null;
    }
    function isOutputName(nm) {
        var base = nm;
        if (base.length > HID_SUFFIX.length && base.substring(base.length - HID_SUFFIX.length) === HID_SUFFIX) {
            base = base.substring(0, base.length - HID_SUFFIX.length);
        }
        return base === NAME_NEW || base === NAME_ORIG ||
            base.indexOf("PLAN - Dashed Lines (converted") === 0 ||
            base.indexOf("PLAN - Dashed Segments (original") === 0 ||
            base.indexOf("PLAN - Curve Fragments (original") === 0;
    }

    var srcs = [], i, j, k;
    for (i = 0; i < doc.layers.length; i++) {
        var nm = doc.layers[i].name;
        if (isOutputName(nm)) continue;
        for (j = 0; j < CFG.SOURCE_PREFIXES.length; j++) {
            if (nm.indexOf(CFG.SOURCE_PREFIXES[j]) === 0) { srcs.push(doc.layers[i]); break; }
        }
    }
    var usedFallbackAll = false;
    if (!srcs.length) {
        if (!CFG.FALLBACK_ALL_LAYERS) {
            return toJson({ ok: false, error: "Sorted plan layers were not found." });
        }
        usedFallbackAll = true;
        for (i = 0; i < doc.layers.length; i++) {
            if (!isOutputName(doc.layers[i].name)) srcs.push(doc.layers[i]);
        }
    }

    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    pInit();

    var created = {}, toHide = [];
    function outLayers(hiddenTwin, S) {
        var key = hiddenTwin ? "H" : "V";
        if (created[key]) return created[key];
        var dst = doc.layers.add(); dst.name = NAME_NEW + (hiddenTwin ? HID_SUFFIX : "");
        var orig = doc.layers.add(); orig.name = NAME_ORIG + (hiddenTwin ? HID_SUFFIX : "");
        try { dst.move(S, ElementPlacement.PLACEBEFORE); } catch (e) {}
        try { orig.move(S, ElementPlacement.PLACEAFTER); } catch (e) {}
        toHide.push(orig); if (hiddenTwin) toHide.push(dst);
        created[key] = { dst: dst, orig: orig };
        return created[key];
    }

    var totLines = 0, totPieces = 0, totClosed = 0, totFail = 0, cancelled = false;

    for (var si = 0; si < srcs.length && !cancelled; si++) {
        var S = srcs[si];
        var wasVisible = S.visible, wasLocked = S.locked;
        var hiddenTwin = (S.name.indexOf(HID_SUFFIX) !== -1) || !wasVisible;
        S.locked = false;

        var items = S.pageItems, n = items.length, pieces = [], t0 = new Date().getTime(), dupIndex = {};
        for (k = 0; k < n; k++) {
            if ((k & 127) === 0) {
                pSet("Reading " + S.name.substring(0, 26), k, n, t0);
                if (pCancel()) { cancelled = true; break; }
            }
            var it = items[k];
            try {
                if (it.typename !== "PathItem") continue;
                var gbx = it.geometricBounds;
                if (Math.abs(gbx[2] - gbx[0]) > CFG.MAX_PIECE_LEN || Math.abs(gbx[1] - gbx[3]) > CFG.MAX_PIECE_LEN) continue;
                if (it.closed || !it.stroked || it.filled) continue;
                if (it.strokeWidth > CFG.MAX_STROKE_WIDTH) continue;
                if (it.strokeDashes && it.strokeDashes.length) continue;
                if (it.parent.typename !== "Layer") continue;
                var pp = it.pathPoints, np0 = pp.length;
                if (np0 < 2) continue;
                var pts = [];
                for (var q = 0; q < np0; q++) pts.push(pp[q].anchor);
                var len = polyLen(pts);
                if (len > CFG.MAX_PIECE_LEN || len < 0.05) continue;
                var ta = outward(pts, false), tb = outward(pts, true);
                if (!ta || !tb) continue;
                var key = colorKey(it.strokeColor) + "|" + it.strokeWidth + "|" + it.strokeCap + "|" + it.strokeJoin;
                var fa = Math.round(pts[0][0] * 20) + "," + Math.round(pts[0][1] * 20);
                var fb = Math.round(pts[np0 - 1][0] * 20) + "," + Math.round(pts[np0 - 1][1] * 20);
                var dupKey = key + "|" + np0 + "|" + (fa < fb ? fa + ";" + fb : fb + ";" + fa);
                if (dupIndex[dupKey]) { dupIndex[dupKey].dups.push(it); continue; }
                pieces.push({
                    it: it, dups: [], pts: pts, len: len, key: key,
                    end: [[pts[0][0], pts[0][1]], [pts[np0 - 1][0], pts[np0 - 1][1]]],
                    tan: [ta, tb]
                });
                dupIndex[dupKey] = pieces[pieces.length - 1];
            } catch (e) {}
        }
        if (cancelled) { S.visible = wasVisible; S.locked = wasLocked; break; }

        pText("Matching pieces...");
        var G = Math.max(CFG.MAX_GAP, 4), grid = {};
        for (i = 0; i < pieces.length; i++) {
            for (var e = 0; e < 2; e++) {
                var gk = Math.floor(pieces[i].end[e][0] / G) + "," + Math.floor(pieces[i].end[e][1] / G);
                (grid[gk] = grid[gk] || []).push({ i: i, e: e });
            }
        }
        var best = {};
        for (i = 0; i < pieces.length; i++) {
            var A = pieces[i];
            for (var ea = 0; ea < 2; ea++) {
                var pa = A.end[ea], ta2 = A.tan[ea], tal = Math.sqrt(ta2[0] * ta2[0] + ta2[1] * ta2[1]);
                var bs = null, dx, dy, cx = Math.floor(pa[0] / G), cy = Math.floor(pa[1] / G);
                for (dx = -1; dx <= 1; dx++) for (dy = -1; dy <= 1; dy++) {
                    var lst = grid[(cx + dx) + "," + (cy + dy)]; if (!lst) continue;
                    for (var m = 0; m < lst.length; m++) {
                        var c = lst[m];
                        if (c.i === i && c.e === ea) continue;
                        var B = pieces[c.i];
                        if (B.key !== A.key) continue;
                        var pb = B.end[c.e], d = dist(pa, pb);
                        if (d > CFG.MAX_GAP) continue;
                        var tb2 = B.tan[c.e], tbl = Math.sqrt(tb2[0] * tb2[0] + tb2[1] * tb2[1]);
                        var cos = -(ta2[0] * tb2[0] + ta2[1] * tb2[1]) / (tal * tbl);
                        if (d > CFG.TOUCH_TOL) {
                            if (cos < CFG.MIN_COS) continue;
                            var gx = pb[0] - pa[0], gy = pb[1] - pa[1];
                            if ((ta2[0] * gx + ta2[1] * gy) / (tal * d) < CFG.MIN_COS) continue;
                            if (-(tb2[0] * gx + tb2[1] * gy) / (tbl * d) < CFG.MIN_COS) continue;
                        } else if (cos < 0.3) { continue; }
                        var score = d + (1 - cos) * 2;
                        if (!bs || score < bs.score) bs = { score: score, j: c.i, e2: c.e };
                    }
                }
                if (bs) best[i + ":" + ea] = bs;
            }
        }
        var links = {}, bk;
        for (bk in best) {
            var bb = best[bk], parts = bk.split(":"), ii = parseInt(parts[0], 10), ee = parseInt(parts[1], 10);
            var back = best[bb.j + ":" + bb.e2];
            if (back && back.j === ii && back.e2 === ee) links[bk] = { j: bb.j, e2: bb.e2 };
        }

        var visited = {}, chains = [];
        for (i = 0; i < pieces.length; i++) {
            if (visited[i]) continue;
            visited[i] = true;
            var chain = [[i, 0]], closed = false, cur = i + ":1", lk;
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
            var gaps = [], z;
            for (z = 1; z < chain.length; z++) {
                var ea0 = pieces[chain[z - 1][0]].end[1 - chain[z - 1][1]], eb0 = pieces[chain[z][0]].end[chain[z][1]];
                var gd = dist(ea0, eb0); if (gd >= CFG.MIN_GAP) gaps.push(gd);
            }
            if (closed) {
                var ec = pieces[chain[chain.length - 1][0]].end[1 - chain[chain.length - 1][1]], es = pieces[chain[0][0]].end[chain[0][1]];
                var gc = dist(ec, es); if (gc >= CFG.MIN_GAP) gaps.push(gc);
            }
            if (gaps.length < 2 || gaps.length + 1 < CFG.MIN_DASHES) continue;
            var sorted = gaps.slice(0).sort(function (a, b3) { return a - b3; });
            var median = sorted[Math.floor(sorted.length / 2)], okCount = 0;
            for (z = 0; z < gaps.length; z++) {
                if (Math.abs(gaps[z] - median) <= CFG.GAP_REGULARITY * median + 0.3) okCount++;
            }
            if (okCount < CFG.GAP_REGULAR_FRACTION * gaps.length) continue;
            chains.push({ list: chain, closed: closed });
        }

        if (!chains.length) { S.visible = wasVisible; S.locked = wasLocked; continue; }
        var OL = outLayers(hiddenTwin, S), tb0 = new Date().getTime();
        S.visible = true;
        for (var ci = 0; ci < chains.length; ci++) {
            if ((ci & 15) === 0) {
                pSet("Converting", ci, chains.length, tb0);
                if (pCancel()) { cancelled = true; break; }
            }
            var ch = chains[ci], ref = pieces[ch.list[0][0]].it;
            try {
                var all = [], cj;
                for (cj = 0; cj < ch.list.length; cj++) {
                    var pc = pieces[ch.list[cj][0]], rev = (ch.list[cj][1] === 1);
                    var ppx = pc.it.pathPoints, cnt = ppx.length, arr = [];
                    for (z = 0; z < cnt; z++) { var ptx = ppx[z]; arr.push({ a: ptx.anchor, l: ptx.leftDirection, r: ptx.rightDirection }); }
                    if (rev) { arr.reverse(); for (z = 0; z < arr.length; z++) { var tmp = arr[z].l; arr[z].l = arr[z].r; arr[z].r = tmp; } }
                    for (z = 0; z < arr.length; z++) {
                        if (z === 0 && all.length && dist(all[all.length - 1].a, arr[0].a) <= CFG.TOUCH_TOL) {
                            all[all.length - 1].r = arr[0].r;
                        } else {
                            all.push(arr[z]);
                        }
                    }
                }
                if (ch.closed && all.length > 2 && dist(all[all.length - 1].a, all[0].a) <= CFG.TOUCH_TOL) {
                    all[0].l = all[all.length - 1].l; all.pop();
                }
                var np = S.pathItems.add();
                for (z = 0; z < all.length; z++) {
                    var npt = np.pathPoints.add();
                    npt.anchor = all[z].a; npt.leftDirection = all[z].l; npt.rightDirection = all[z].r;
                }
                np.closed = ch.closed;
                np.filled = false; np.stroked = true;
                np.strokeColor = ref.strokeColor; np.strokeWidth = ref.strokeWidth;
                try { np.strokeCap = ref.strokeCap; } catch (e) {}
                try { np.strokeJoin = ref.strokeJoin; } catch (e) {}
                try { np.strokeMiterLimit = ref.strokeMiterLimit; } catch (e) {}
                try { np.opacity = ref.opacity; } catch (e) {}
                np.strokeDashes = [CFG.DASH, CFG.GAP];
                try { np.move(OL.dst, ElementPlacement.PLACEATBEGINNING); } catch (e) {}
                for (cj = 0; cj < ch.list.length; cj++) {
                    var pcs = pieces[ch.list[cj][0]], mv = [pcs.it], dd;
                    for (dd = 0; dd < pcs.dups.length; dd++) mv.push(pcs.dups[dd]);
                    for (dd = 0; dd < mv.length; dd++) {
                        var oi = mv[dd];
                        try { oi.move(OL.orig, ElementPlacement.PLACEATBEGINNING); }
                        catch (e) {
                            try {
                                var lk0 = oi.locked; oi.locked = false;
                                oi.move(OL.orig, ElementPlacement.PLACEATBEGINNING);
                                oi.locked = lk0;
                            } catch (e2) { totFail++; }
                        }
                    }
                    totPieces += mv.length - 1;
                }
                totLines++; totPieces += ch.list.length; if (ch.closed) totClosed++;
            } catch (eChain) { totFail++; }
        }
        S.visible = wasVisible; S.locked = wasLocked;
    }

    for (var h = 0; h < toHide.length; h++) { try { toHide[h].visible = false; } catch (e) {} }
    pClose();
    app.userInteractionLevel = oldUI;
    try { app.redraw(); } catch (e) {}

    var summary =
        (cancelled ? "CANCELLED: " : "") +
        "Converted " + totPieces + " piece(s) into " + totLines + " dashed line(s) (" + totClosed + " closed), " +
        "dash " + CFG.DASH + " pt / gap " + CFG.GAP + " pt" +
        (usedFallbackAll ? " [processed all layers]" : "") +
        (totFail ? " (" + totFail + " failed)" : "") + ".";

    return toJson({
        ok: !cancelled,
        cancelled: cancelled,
        message: summary,
        stats: {
            pieces: totPieces,
            lines: totLines,
            closed: totClosed,
            dash: CFG.DASH,
            gap: CFG.GAP,
            failed: totFail,
            processedAllLayers: usedFallbackAll
        }
    });
})();
__VG_RESULT__;
