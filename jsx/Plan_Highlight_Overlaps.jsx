#target illustrator
/*
  Plan_Highlight_Overlaps.jsx (Panel-compatible)
  Evaluates to a JSON string at top level for VGTools.runScript.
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
        return toJson({ ok: false, error: "Open an Illustrator document first." });
    }
    var doc = app.activeDocument;

    var CFG = {
        DRY_RUN: (typeof payload.dryRun === "boolean") ? payload.dryRun : false,
        ANGLE_TOL: 0.1,
        PERP_TOL: 0.05,
        MIN_OVERLAP: 0.5,
        MIN_LENGTH: 0.2,
        EQUAL_LEN_TOL: 0.05,
        SAME_STYLE_ONLY: (typeof payload.sameStyleOnly === "boolean") ? payload.sameStyleOnly : false,
        BRING_TO_FRONT: (typeof payload.bringToFront === "boolean") ? payload.bringToFront : true,
        RED: [255, 0, 0],
        SKIP_LAYER_NAMES: ["(original, hidden)"]
    };

    var win = null, lbl = null, bar = null;
    function pInit() {
        try {
            win = new Window("palette", "Highlight overlapping lines");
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
                case "SpotColor": return "spot:" + c.spot.name;
                default: return c.typename;
            }
        } catch (e) { return "?"; }
    }
    function skipLayer(L) {
        for (var s = 0; s < CFG.SKIP_LAYER_NAMES.length; s++) {
            if (L.name.indexOf(CFG.SKIP_LAYER_NAMES[s]) !== -1) return true;
        }
        return false;
    }

    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    pInit();

    var segs = [], order = 0, total = 0, li, k, cancelled = false;
    var layerItems = [];
    for (li = 0; li < doc.layers.length; li++) {
        var L = doc.layers[li];
        var ok = true;
        try { if (!L.visible || L.locked || skipLayer(L)) ok = false; } catch (e) { ok = false; }
        if (!ok) { layerItems.push(null); continue; }
        var pi = L.pageItems; layerItems.push(pi); total += pi.length;
    }

    var t0 = new Date().getTime(), done = 0, skippedLocked = 0;
    for (li = doc.layers.length - 1; li >= 0 && !cancelled; li--) {
        var items = layerItems[li]; if (!items) continue;
        var n = items.length;
        for (k = n - 1; k >= 0; k--) {
            if ((done++ & 255) === 0) {
                pSet("Scanning lines", done, total, t0);
                if (pCancel()) { cancelled = true; break; }
            }
            var it = items[k];
            try {
                if (it.typename !== "PathItem") continue;
                if (!it.stroked || it.closed || it.guides || it.hidden) continue;
                if (it.locked) { skippedLocked++; continue; }
                var gbx = it.geometricBounds;
                var l = Math.min(gbx[0], gbx[2]), r = Math.max(gbx[0], gbx[2]), t = Math.max(gbx[1], gbx[3]), b = Math.min(gbx[1], gbx[3]);
                var x0, y0, x1, y1;
                if (t - b < 0.02) { x0 = l; x1 = r; y0 = y1 = (t + b) / 2; }
                else if (r - l < 0.02) { x0 = x1 = (l + r) / 2; y0 = b; y1 = t; }
                else {
                    var pp = it.pathPoints;
                    if (pp.length !== 2) continue;
                    var a0 = pp[0].anchor, a1 = pp[1].anchor;
                    x0 = a0[0]; y0 = a0[1]; x1 = a1[0]; y1 = a1[1];
                }
                var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy);
                if (len < CFG.MIN_LENGTH) continue;
                if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0)) {
                    var tx = x0, ty = y0; x0 = x1; y0 = y1; x1 = tx; y1 = ty; dx = -dx; dy = -dy;
                }
                var th = Math.atan2(dy, dx);
                var ux = Math.cos(th), uy = Math.sin(th);
                var c = -uy * x0 + ux * y0;
                var s = (CFG.SAME_STYLE_ONLY) ? (colorKey(it.strokeColor) + "|" + it.strokeWidth) : "";
                segs.push({
                    it: it, len: len, th: th * 180 / Math.PI, c: c,
                    t0: ux * x0 + uy * y0, t1: ux * x1 + uy * y1, ux: ux, uy: uy,
                    ord: order++, style: s, flag: false
                });
            } catch (e) {}
        }
    }

    if (cancelled) {
        pClose();
        app.userInteractionLevel = oldUI;
        return toJson({ ok: false, cancelled: true, error: "Cancelled by user. Nothing was changed." });
    }

    pText("Finding overlaps...");
    var cellA = Math.max(CFG.ANGLE_TOL, 0.01), cellC = Math.max(CFG.PERP_TOL * 2, 0.02);
    var buckets = {}, si;
    var maxKA = Math.round(90 / cellA), minKA = Math.round(-90 / cellA) + 1;
    function bkey(ka, kc) { return ka + "|" + kc; }

    for (si = 0; si < segs.length; si++) {
        var sg = segs[si];
        sg.ka = Math.round(sg.th / cellA); sg.kc = Math.round(sg.c / cellC);
        var kk = bkey(sg.ka, sg.kc);
        (buckets[kk] = buckets[kk] || []).push(si);
    }

    var pairs = 0, groupsHit = 0;
    for (si = 0; si < segs.length; si++) {
        if ((si & 1023) === 0) {
            pSet("Comparing", si, segs.length, t0);
            if (pCancel()) { cancelled = true; break; }
        }
        var A = segs[si], dka, dkc;
        var hitA = false;
        for (dka = -1; dka <= 1; dka++) {
            var ka2 = A.ka + dka, flip = 1;
            if (ka2 > maxKA) { ka2 -= 2 * maxKA; flip = -1; }
            else if (ka2 < minKA) { ka2 += 2 * maxKA; flip = -1; }
            for (dkc = -1; dkc <= 1; dkc++) {
                var lst = buckets[bkey(ka2, flip * (A.kc + dkc))];
                if (!lst) continue;
                for (var m = 0; m < lst.length; m++) {
                    var B = segs[lst[m]];
                    if (B.ord <= A.ord) continue;
                    if (CFG.SAME_STYLE_ONLY && A.style !== B.style) continue;
                    var dth = Math.abs(A.th - B.th); if (dth > 90) dth = 180 - dth;
                    if (dth > CFG.ANGLE_TOL) continue;
                    var nx = -A.uy, ny = A.ux;
                    var Bp0x = -B.uy * B.c + B.ux * B.t0, Bp0y = B.ux * B.c + B.uy * B.t0;
                    var Bp1x = -B.uy * B.c + B.ux * B.t1, Bp1y = B.ux * B.c + B.uy * B.t1;
                    var d0 = nx * Bp0x + ny * Bp0y - A.c, d1 = nx * Bp1x + ny * Bp1y - A.c;
                    if (Math.abs(d0) > CFG.PERP_TOL || Math.abs(d1) > CFG.PERP_TOL) continue;
                    var q0 = A.ux * Bp0x + A.uy * Bp0y, q1 = A.ux * Bp1x + A.uy * Bp1y;
                    var bLo = Math.min(q0, q1), bHi = Math.max(q0, q1);
                    var aLo = Math.min(A.t0, A.t1), aHi = Math.max(A.t0, A.t1);
                    var ov = Math.min(aHi, bHi) - Math.max(aLo, bLo);
                    if (ov < CFG.MIN_OVERLAP) continue;
                    pairs++;
                    var victim;
                    if (Math.abs(A.len - B.len) <= CFG.EQUAL_LEN_TOL) victim = B;
                    else victim = (A.len < B.len) ? A : B;
                    if (!victim.flag) { victim.flag = true; }
                    hitA = true;
                }
            }
        }
        if (hitA) groupsHit++;
    }

    if (cancelled) {
        pClose();
        app.userInteractionLevel = oldUI;
        return toJson({ ok: false, cancelled: true, error: "Cancelled by user. Nothing was changed." });
    }

    var nFlag = 0;
    for (si = 0; si < segs.length; si++) { if (segs[si].flag) nFlag++; }

    var changed = 0, failed = 0;
    if (!CFG.DRY_RUN) {
        var red = new RGBColor();
        red.red = CFG.RED[0]; red.green = CFG.RED[1]; red.blue = CFG.RED[2];
        var tH = new Date().getTime(), cnt = 0;
        for (si = 0; si < segs.length; si++) {
            if (!segs[si].flag) continue;
            if ((cnt++ & 63) === 0) {
                pSet("Highlighting", cnt, nFlag, tH);
                if (pCancel()) { cancelled = true; break; }
            }
            try {
                segs[si].it.strokeColor = red;
                if (CFG.BRING_TO_FRONT) {
                    try { segs[si].it.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (e) {}
                }
                changed++;
            } catch (e) { failed++; }
        }
    }

    pClose();
    app.userInteractionLevel = oldUI;
    try { app.redraw(); } catch (e) {}

    var highlightedCount = CFG.DRY_RUN ? 0 : changed;
    var summary =
        (cancelled ? "CANCELLED: " : "") +
        (CFG.DRY_RUN ? "[DRY RUN] " : "") +
        "Checked " + segs.length + " line(s), " + pairs + " overlap pair(s), " +
        "highlighted " + highlightedCount + " in red" +
        (skippedLocked ? " (" + skippedLocked + " locked skipped)" : "") +
        (failed ? " (" + failed + " failed)" : "") + ".";

    return toJson({
        ok: !cancelled,
        cancelled: cancelled,
        dryRun: CFG.DRY_RUN,
        message: summary,
        checked: segs.length,
        pairs: pairs,
        flagged: nFlag,
        highlighted: highlightedCount,
        failed: failed,
        skippedLocked: skippedLocked
    });
})();
__VG_RESULT__;
