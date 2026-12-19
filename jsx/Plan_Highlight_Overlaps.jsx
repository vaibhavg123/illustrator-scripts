#target illustrator
/*
  Plan_Highlight_Overlaps.jsx
  ------------------------------------------------------------------
  Finds straight lines that lie ON TOP OF each other (same line, overlapping
  range) and highlights them with a RED stroke:

    * a short line lying on a longer line      -> the SHORT line turns red,
                                                   the LONG line stays as it is
    * identical / duplicate lines stacked      -> all copies except the bottom
      one turn red (the bottom one stays as it is)
    * partly overlapping lines of similar length -> the shorter one (or, if equal,
      the one on top) turns red

  Only the stroke colour of the highlighted lines is changed (to red).
  Optionally the highlighted lines are brought to the front of their layer so
  the red is not hidden under the line it overlaps (BRING_TO_FRONT).

  Works on straight lines: 2-point lines at any angle and horizontal /
  vertical lines (even if they have extra collinear points).
  Hidden and locked layers, hidden items and guides are skipped.

  Run with DRY_RUN = true first to only count.   Hold SHIFT to cancel.
  Tip: Edit > Undo (Ctrl/Cmd+Z) reverts the highlighting; work on a copy.
*/
(function () {
    if (app.documents.length === 0) { alert("Open the file first."); return; }
    var doc = app.activeDocument;

    var CFG = {
        DRY_RUN: false,
        ANGLE_TOL: 0.1,          // degrees: lines count as parallel within this
        PERP_TOL: 0.05,          // pt: lines count as the same line within this distance
        MIN_OVERLAP: 0.5,        // pt: shared length needed to count as overlapping
        MIN_LENGTH: 0.2,         // ignore lines shorter than this
        EQUAL_LEN_TOL: 0.05,     // lengths within this are "equal" (stack of duplicates)
        SAME_STYLE_ONLY: false,  // true = only overlaps between lines with identical stroke colour+weight
        BRING_TO_FRONT: true,    // highlighted lines are moved to the front of their layer
        RED: [255, 0, 0],
        SKIP_LAYER_NAMES: ["(original, hidden)"]   // layers whose name contains these are skipped
    };

    // ---------- progress ----------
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
        for (var s = 0; s < CFG.SKIP_LAYER_NAMES.length; s++) { if (L.name.indexOf(CFG.SKIP_LAYER_NAMES[s]) !== -1) return true; }
        return false;
    }

    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    pInit();

    // ---------- collect straight line segments ----------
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
    for (li = doc.layers.length - 1; li >= 0 && !cancelled; li--) {        // bottom layer first => order = z-order
        var items = layerItems[li]; if (!items) continue;
        var n = items.length;
        for (k = n - 1; k >= 0; k--) {
            if ((done++ & 255) === 0) { pSet("Scanning lines", done, total, t0); if (pCancel()) { cancelled = true; break; } }
            var it = items[k];
            try {
                if (it.typename !== "PathItem") continue;
                if (!it.stroked || it.closed || it.guides || it.hidden) continue;
                if (it.locked) { skippedLocked++; continue; }
                var gbx = it.geometricBounds;
                var l = Math.min(gbx[0], gbx[2]), r = Math.max(gbx[0], gbx[2]), t = Math.max(gbx[1], gbx[3]), b = Math.min(gbx[1], gbx[3]);
                var x0, y0, x1, y1;
                if (t - b < 0.02) { x0 = l; x1 = r; y0 = y1 = (t + b) / 2; }                // horizontal (any point count)
                else if (r - l < 0.02) { x0 = x1 = (l + r) / 2; y0 = b; y1 = t; }           // vertical
                else {
                    var pp = it.pathPoints;
                    if (pp.length !== 2) continue;
                    var a0 = pp[0].anchor, a1 = pp[1].anchor;
                    x0 = a0[0]; y0 = a0[1]; x1 = a1[0]; y1 = a1[1];
                }
                var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy);
                if (len < CFG.MIN_LENGTH) continue;
                // canonical direction: angle in (-90, 90]
                if (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0)) { var tx = x0, ty = y0; x0 = x1; y0 = y1; x1 = tx; y1 = ty; dx = -dx; dy = -dy; }
                var th = Math.atan2(dy, dx);                           // (-pi/2, pi/2]
                var ux = Math.cos(th), uy = Math.sin(th);
                var c = -uy * x0 + ux * y0;                            // signed distance of line from origin
                var s = (CFG.SAME_STYLE_ONLY) ? (colorKey(it.strokeColor) + "|" + it.strokeWidth) : "";
                segs.push({ it: it, len: len, th: th * 180 / Math.PI, c: c, t0: ux * x0 + uy * y0, t1: ux * x1 + uy * y1, ux: ux, uy: uy,
                            ord: order++, style: s, flag: false });
            } catch (e) {}
        }
    }
    if (cancelled) { pClose(); app.userInteractionLevel = oldUI; alert("Cancelled. Nothing was changed."); return; }

    // ---------- bucket by angle + offset ----------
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
        if ((si & 1023) === 0) { pSet("Comparing", si, segs.length, t0); if (pCancel()) { cancelled = true; break; } }
        var A = segs[si], dka, dkc;
        var hitA = false;
        for (dka = -1; dka <= 1; dka++) {
            var ka2 = A.ka + dka, flip = 1;
            if (ka2 > maxKA) { ka2 -= 2 * maxKA; flip = -1; }               // wrap around +-90 degrees: offset sign flips
            else if (ka2 < minKA) { ka2 += 2 * maxKA; flip = -1; }
            for (dkc = -1; dkc <= 1; dkc++) {
                var lst = buckets[bkey(ka2, flip * (A.kc + dkc))];
                if (!lst) continue;
                for (var m = 0; m < lst.length; m++) {
                    var B = segs[lst[m]];
                    if (B.ord <= A.ord) continue;                           // each pair once
                    if (CFG.SAME_STYLE_ONLY && A.style !== B.style) continue;
                    // parallel?
                    var dth = Math.abs(A.th - B.th); if (dth > 90) dth = 180 - dth;
                    if (dth > CFG.ANGLE_TOL) continue;
                    // same line? perpendicular distance of B's endpoints from A's line
                    var nx = -A.uy, ny = A.ux;
                    // endpoints of B rebuilt from its offset (c) and positions along its direction (t0,t1)
                    var Bp0x = -B.uy * B.c + B.ux * B.t0, Bp0y = B.ux * B.c + B.uy * B.t0;
                    var Bp1x = -B.uy * B.c + B.ux * B.t1, Bp1y = B.ux * B.c + B.uy * B.t1;
                    var d0 = nx * Bp0x + ny * Bp0y - A.c, d1 = nx * Bp1x + ny * Bp1y - A.c;
                    if (Math.abs(d0) > CFG.PERP_TOL || Math.abs(d1) > CFG.PERP_TOL) continue;
                    // overlap along A's direction
                    var q0 = A.ux * Bp0x + A.uy * Bp0y, q1 = A.ux * Bp1x + A.uy * Bp1y;
                    var bLo = Math.min(q0, q1), bHi = Math.max(q0, q1);
                    var aLo = Math.min(A.t0, A.t1), aHi = Math.max(A.t0, A.t1);
                    var ov = Math.min(aHi, bHi) - Math.max(aLo, bLo);
                    if (ov < CFG.MIN_OVERLAP) continue;
                    pairs++;
                    var victim;
                    if (Math.abs(A.len - B.len) <= CFG.EQUAL_LEN_TOL) victim = B;      // duplicates: keep the bottom one, flag the top
                    else victim = (A.len < B.len) ? A : B;                              // keep the longer line
                    if (!victim.flag) { victim.flag = true; }
                    hitA = true;
                }
            }
        }
        if (hitA) groupsHit++;
    }
    if (cancelled) { pClose(); app.userInteractionLevel = oldUI; alert("Cancelled. Nothing was changed."); return; }

    var nFlag = 0;
    for (si = 0; si < segs.length; si++) { if (segs[si].flag) nFlag++; }

    // ---------- highlight ----------
    var changed = 0, failed = 0;
    if (!CFG.DRY_RUN) {
        var red = new RGBColor(); red.red = CFG.RED[0]; red.green = CFG.RED[1]; red.blue = CFG.RED[2];
        var tH = new Date().getTime(), cnt = 0;
        for (si = 0; si < segs.length; si++) {
            if (!segs[si].flag) continue;
            if ((cnt++ & 63) === 0) { pSet("Highlighting", cnt, nFlag, tH); if (pCancel()) { cancelled = true; break; } }
            try {
                segs[si].it.strokeColor = red;
                if (CFG.BRING_TO_FRONT) { try { segs[si].it.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (e) {} }
                changed++;
            } catch (e) { failed++; }
        }
    }
    pClose();
    app.userInteractionLevel = oldUI;
    app.redraw();
    alert((CFG.DRY_RUN ? "DRY RUN - nothing changed.\n" : (cancelled ? "CANCELLED (partly done).\n" : "Done.\n")) +
          "Straight lines checked: " + segs.length + "\nOverlapping pairs found: " + pairs +
          "\nLines highlighted in red: " + (CFG.DRY_RUN ? nFlag + " (would be)" : changed) +
          (failed ? "\n" + failed + " could not be changed." : "") +
          (skippedLocked ? "\nLocked lines skipped: " + skippedLocked : "") +
          "\nThe longest line of each overlap was left unchanged.");
})();
