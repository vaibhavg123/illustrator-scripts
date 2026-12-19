#target illustrator
/*
  Plan_Text_Organizer.jsx   -   universal, rule-driven text sorter
  ------------------------------------------------------------------
  1. REPLACES words / phrases   (table REPLACEMENTS below)
        PRIMARY SUITE -> PRIMARY BEDROOM,   PWDR -> POWDER
     Case is kept (upper stays upper, Title stays Title), line breaks inside
     a phrase are kept, and character formatting is kept (only the changed
     letters are replaced).

  2. MOVES every text to a layer chosen by a rule   (table RULES below)
     - first matching rule wins (top to bottom)
     - every rule has its own layer, so each kind of text can be switched
       on / off separately
     - "not needed" texts (wall types, header heights, opening tags...) go to
       their own layers that are switched OFF  (visible:false)

  3. MIXED FRAMES: if one text frame contains lines that belong to different
     rules (e.g. a room name + its ceiling height) each line is matched
     separately.  With SPLIT_MIXED_FRAMES the frame is duplicated once per
     layer and the other lines are blanked in each copy, so every line stays
     exactly where it was.  The original frame is kept on a hidden layer.

  NOTHING IS DELETED.  Colour, font, size and position are not changed.

  ----------------------------------------------------------------
  HOW TO EXTEND  (edit only the two tables below)
  ----------------------------------------------------------------
  New replacement :  add   { find: "OLD WORDS", to: "NEW WORDS" }  to REPLACEMENTS
  New text layer  :  add a rule to RULES, e.g.
        { layer: "TEXT - Fridge", any: [ /\bREFRIG(ERATOR)?\b/i, "FRIDGE" ] }
     rule fields (all optional except layer):
        layer    name of the layer (created if missing, reused if it exists)
        any      list of tests - text matches if ANY test matches
                 (RegExp = pattern;  "string" = case-insensitive "contains")
        all      list of tests - text must match ALL of them
        exact    list of strings - the whole text must equal one of them
        sizeMin / sizeMax   font size range in pt (sizeMax is exclusive)
        color    "black" | "colored" | "any"
        visible  false = the layer is switched off after the run
     Rules are tested top to bottom: put specific rules ABOVE general ones.
     Do not use the /g flag in regular expressions.

  Run with DRY_RUN = true first to read the report.  Hold SHIFT to cancel.
*/
(function () {
    if (app.documents.length === 0) { alert("Open the file first."); return; }
    var doc = app.activeDocument;

    // =====================================================================
    //  SETTINGS
    // =====================================================================
    var SETTINGS = {
        DRY_RUN: false,
        SPLIT_MIXED_FRAMES: true,
        UNMATCHED_LAYER: "TEXT - Other (unsorted)",   // null = leave unmatched text where it is
        ORIGINALS_LAYER: "TEXT - Original frames (split, hidden)",
        INCLUDE_HIDDEN_LAYERS: false,   // false = text on hidden layers is not touched
        REPLACE_FALLBACK_WHOLE: true,   // if a partial replace fails, set the whole text (may flatten mixed formatting)
        GRAY_100_IS_BLACK: true,
        PROGRESS: true,
        WRITE_REPORT: true
    };

    // =====================================================================
    //  1. REPLACEMENTS   (whole words, case-insensitive, case of the original is kept)
    // =====================================================================
    var REPLACEMENTS = [
        { find: "PRIMARY SUITE", to: "PRIMARY BEDROOM" },
        { find: "PWDR",          to: "POWDER" }
        // { find: "W.I.C", to: "WALK-IN CLOSET" },
    ];

    // =====================================================================
    //  2. RULES   (first match wins)
    // =====================================================================
    var RULES = [
        // ---- required: main texts --------------------------------------
        { layer: "ANNOT - Ceiling Heights", any: [/\bCLG\b/i] },

        // ---- required: individual items, one layer each -----------------
        { layer: "TEXT - Coats",   any: [/\bCOATS?\b/i] },
        { layer: "TEXT - Closet",  any: [/\bCLOSET\b/i, /\bCLS\b/i] },
        { layer: "TEXT - REF",     any: [/\bREF\b/i] },
        { layer: "TEXT - DW",      any: [/\bDW\b/i, /\bD\/W\b/i] },
        { layer: "TEXT - WH",      any: [/\bWH\b/i, /\bW\.H\b/i] },
        { layer: "TEXT - Shelves", any: [/\bSHELV(ES|ING)\b/i, /\bSHELF\b/i] },

        // ---- NOT needed (own layers, switched off) -----------------------
        { layer: "TEXT (not needed) - Wall Types",      visible: false, any: [/^\s*\d+\s*X\s*\d+\s+(WET\s+)?WALL/i] },                 // 2X6 WALL, 2X4 WALL
        { layer: "TEXT (not needed) - Header Heights",  visible: false, any: [/H\.\s*H\./i] },                                          // 8'-0" H.H.
        { layer: "TEXT (not needed) - Opening Tags",    visible: false, any: [/\b\d{4,5}\s*(FX|SH|CSMT|DWO|SLGD|SGD|TUB|GARAGE DOOR)\b/i, /\b\d{4}TUB\b/i, /\(TEMP\.?\)/i, /^\s*\d-\d{4}/] },   // 4060 FX
        { layer: "TEXT (not needed) - Opening Sizes",   visible: false, any: [/^\s*\d{4,5}\s*$/] },                                    // 2680, 2880
        { layer: "TEXT (not needed) - Shelf & Rod Specs", visible: false, any: [/\b\d+\s*["\u201D\u2033]\s*\d+S\s*(&\s*\d+R)?/i, /\b\d+S\s*&\s*\d+R\b/i] },   // 12" 2S&2R

        // ---- required: dimensions, titles, room names -------------------
        { layer: "ANNOT - Titles & Scale", sizeMin: 40 },
        { layer: "ANNOT - Titles & Scale", any: [/SCALE\s*:/i, /^\s*\d+\/\d+\s*["\u201D\u2033]\s*=/, /FLOOR PLAN/i, /\bOPTION\b/i, /PAGE\s*\d/i, /ELEVATION/i, /^\s*\d\s*$/] },
        { layer: "DIMENSIONS - Text", all: [/^[0-9\s'"\u2019\u201D\u2032\u2033\/\.\-]+$/, /['"\u2019\u201D\u2032\u2033]/] },
        { layer: "TEXT - Room Names", sizeMin: 15, sizeMax: 40 },

        // ---- coloured option notes (green / yellow ...) ----------------
        { layer: "MARKUP - Option Text (colored)", color: "colored" }
    ];

    // =====================================================================
    //  engine - normally no need to edit below
    // =====================================================================
    var HID_SUFFIX = " (from hidden layer)";

    // ---------- progress ----------
    var win = null, lbl = null, bar = null;
    function pInit() {
        if (!SETTINGS.PROGRESS) return;
        try {
            win = new Window("palette", "Text organizer");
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
    function pCancel() { try { return ScriptUI.environment.keyboardState.shiftKey; } catch (e) { return false; } }
    function pClose() { if (win) { try { win.close(); } catch (e) {} win = null; } }

    // ---------- colour ----------
    function rgbOf(c) {
        if (!c) return null;
        var v, k;
        try {
            switch (c.typename) {
                case "RGBColor":  return [c.red, c.green, c.blue];
                case "GrayColor": v = SETTINGS.GRAY_100_IS_BLACK ? 255 * (1 - c.gray / 100) : 255 * (c.gray / 100); return [v, v, v];
                case "CMYKColor": k = c.black / 100;
                    return [255 * (1 - c.cyan / 100) * (1 - k), 255 * (1 - c.magenta / 100) * (1 - k), 255 * (1 - c.yellow / 100) * (1 - k)];
                case "SpotColor": return rgbOf(c.spot.color);
            }
        } catch (e) {}
        return null;
    }
    function colorClass(rgb) {
        if (!rgb) return "black";
        var mx = Math.max(rgb[0], rgb[1], rgb[2]), mn = Math.min(rgb[0], rgb[1], rgb[2]);
        if (mx <= 75) return "black";
        if ((mx - mn) <= 14) return "black";          // grey / white text counts as plain text
        return "colored";
    }

    // ---------- text helpers ----------
    function splitUnits(s) {                          // lines of a frame (separated by \r \n or soft break)
        var out = [], re = /[^\r\n\u0003\u2028\u2029]+/g, m;
        while ((m = re.exec(s)) !== null) {
            if (/\S/.test(m[0])) out.push({ s: m.index, e: m.index + m[0].length, text: m[0] });
            if (m[0].length === 0) re.lastIndex++;
        }
        return out;
    }
    function isAlnum(ch) { return /[A-Za-z0-9]/.test(ch); }
    function adaptCase(orig, repl) {
        if (orig === orig.toUpperCase() && /[A-Za-z]/.test(orig)) return repl.toUpperCase();
        if (/^[A-Z]/.test(orig) && orig.substring(1) === orig.substring(1).toLowerCase()) {
            var parts = repl.split(" "), o = [];
            for (var i = 0; i < parts.length; i++) o.push(parts[i].charAt(0).toUpperCase() + parts[i].substring(1).toLowerCase());
            return o.join(" ");
        }
        return repl;
    }
    function esc(w) { return w.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&"); }

    // edits for ONE replacement rule on string s: [{s,e,repl}] (positions in s)
    function replaceEdits(s, R) {
        var fw = R.find.split(/\s+/), tw = R.to.split(/\s+/), edits = [], k;
        var words = []; for (k = 0; k < fw.length; k++) words.push(esc(fw[k]));
        var re = new RegExp(words.join("\\s+"), "ig"), m;
        while ((m = re.exec(s)) !== null) {
            if (m[0].length === 0) { re.lastIndex++; continue; }
            var before = m.index > 0 ? s.charAt(m.index - 1) : "", after = s.charAt(m.index + m[0].length);
            if ((before && isAlnum(before) && isAlnum(m[0].charAt(0))) || (after && isAlnum(after) && isAlnum(m[0].charAt(m[0].length - 1)))) continue;
            if (fw.length === tw.length) {              // word by word: line breaks / spacing stay
                var wre = /\S+/g, wm, wi = 0;
                while ((wm = wre.exec(m[0])) !== null) {
                    if (wm[0].toUpperCase() !== tw[wi].toUpperCase()) edits.push({ s: m.index + wm.index, e: m.index + wm.index + wm[0].length, repl: adaptCase(wm[0], tw[wi]) });
                    wi++;
                }
            } else {
                edits.push({ s: m.index, e: m.index + m[0].length, repl: adaptCase(m[0], R.to) });
            }
        }
        return edits;
    }
    // all replacement rules in order -> { final, steps:[ [edits] ... ] }
    function computeReplacements(raw) {
        var cur = raw, steps = [], r, e, edits, i;
        for (r = 0; r < REPLACEMENTS.length; r++) {
            edits = replaceEdits(cur, REPLACEMENTS[r]);
            if (!edits.length) continue;
            steps.push(edits);
            for (i = edits.length - 1; i >= 0; i--) { e = edits[i]; cur = cur.substring(0, e.s) + e.repl + cur.substring(e.e); }
        }
        return { final: cur, steps: steps };
    }
    function applyReplacements(tf, steps, finalText) {
        var st, i, e, rg;
        try {
            for (st = 0; st < steps.length; st++) {
                for (i = steps[st].length - 1; i >= 0; i--) {
                    e = steps[st][i];
                    rg = tf.textRange; rg.end = e.e; rg.start = e.s; rg.contents = e.repl;
                }
            }
            return true;
        } catch (err) {
            if (SETTINGS.REPLACE_FALLBACK_WHOLE) { try { tf.contents = finalText; return true; } catch (e2) {} }
            return false;
        }
    }

    // ---------- rule matching ----------
    function norm(s) { return s.replace(/[\r\n\u0003\u2028\u2029]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, ""); }
    function testOne(p, s, su) { return (p instanceof RegExp) ? p.test(s) : (su.indexOf(String(p).toUpperCase()) !== -1); }
    function ruleHit(R, text, size, cc) {
        if (R.sizeMin !== undefined && !(size >= R.sizeMin)) return false;
        if (R.sizeMax !== undefined && !(size < R.sizeMax)) return false;
        if (R.color && R.color !== "any" && cc !== R.color) return false;
        if (!R.any && !R.all && !R.exact) return true;
        var s = norm(text), su = s.toUpperCase(), i, ok = true, anyOk = false;
        if (R.exact || R.any) {
            if (R.exact) for (i = 0; i < R.exact.length; i++) { if (norm(R.exact[i]).toUpperCase() === su) anyOk = true; }
            if (R.any) for (i = 0; i < R.any.length; i++) { if (testOne(R.any[i], s, su)) anyOk = true; }
            ok = anyOk;
        }
        if (ok && R.all) { for (i = 0; i < R.all.length; i++) { if (!testOne(R.all[i], s, su)) { ok = false; break; } } }
        return ok;
    }
    function pickRule(text, size, cc) {
        for (var i = 0; i < RULES.length; i++) { if (ruleHit(RULES[i], text, size, cc)) return RULES[i]; }
        return null;
    }

    // ---------- group helpers ----------
    function isAtomicGroup(g) {
        try { return g.clipped || g.opacity < 100 || g.blendingMode !== BlendModes.NORMAL; } catch (e) { return true; }
    }
    function hasAtomicAncestor(it) {
        var p = it.parent;
        while (p && p.typename === "GroupItem") { if (isAtomicGroup(p)) return true; p = p.parent; }
        return false;
    }
    function unitAttrs(tf, idx, single) {
        var size = NaN, col = null;
        try {
            var ca = single ? tf.textRange.characterAttributes : tf.textRange.characters[idx].characterAttributes;
            size = ca.size; col = rgbOf(ca.fillColor);
        } catch (e) {}
        if (typeof size !== "number" || isNaN(size)) {
            try { var c0 = tf.textRange.characters[idx].characterAttributes; size = c0.size; col = rgbOf(c0.fillColor); } catch (e2) { size = 0; }
        }
        return { size: size, cc: colorClass(col) };
    }

    // =====================================================================
    //  PLAN  (analysis, nothing is changed here)
    // =====================================================================
    var oldUI = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    pInit();

    var srcLayers = [], srcState = [], li, total = 0;
    var layerVisible = {};                 // layer name -> desired visibility
    for (var r0 = 0; r0 < RULES.length; r0++) { if (RULES[r0].visible === false) layerVisible[RULES[r0].layer] = false; }
    for (li = 0; li < doc.layers.length; li++) {
        var L0 = doc.layers[li], vis = true;
        try { vis = L0.visible; } catch (e) {}
        if (!vis && !SETTINGS.INCLUDE_HIDDEN_LAYERS) continue;
        if (L0.name === SETTINGS.ORIGINALS_LAYER) continue;
        srcLayers.push(L0); srcState.push({ visible: vis, locked: L0.locked });
        try { L0.locked = false; } catch (e) {}
        total += L0.textFrames.length;
    }
    function restoreSource() {
        for (var a = 0; a < srcLayers.length; a++) { try { srcLayers[a].locked = srcState[a].locked; srcLayers[a].visible = srcState[a].visible; } catch (e) {} }
    }

    var plan = [], done = 0, cancelled = false, skippedClip = 0, emptyFrames = 0, t0 = new Date().getTime();
    for (li = srcLayers.length - 1; li >= 0 && !cancelled; li--) {
        var SL = srcLayers[li], frames = SL.textFrames, n = frames.length;
        for (var i = n - 1; i >= 0; i--) {
            if ((done++ & 63) === 0) { pSet("Analysing text", done, total, t0); if (pCancel()) { cancelled = true; break; } }
            var tf = frames[i];
            try {
                if (hasAtomicAncestor(tf)) { skippedClip++; continue; }
                var raw = String(tf.contents), rep = computeReplacements(raw);
                var rawUnits = splitUnits(raw), simUnits = splitUnits(rep.final);
                if (!rawUnits.length) { emptyFrames++; continue; }
                var useSim = (simUnits.length === rawUnits.length), groups = {}, order = [], k;
                for (k = 0; k < rawUnits.length; k++) {
                    var txt = useSim ? simUnits[k].text : rawUnits[k].text;
                    var at = unitAttrs(tf, rawUnits[k].s, rawUnits.length === 1);
                    var rule = pickRule(txt, at.size, at.cc), lay = rule ? rule.layer : SETTINGS.UNMATCHED_LAYER;
                    if (!lay) continue;
                    if (!groups[lay]) { groups[lay] = { layer: lay, units: [], texts: [] }; order.push(lay); }
                    groups[lay].units.push(k); groups[lay].texts.push(txt);
                }
                plan.push({ tf: tf, srcName: SL.name, steps: rep.steps, finalText: rep.final, nUnits: rawUnits.length,
                            groups: groups, order: order, hidden: false });
            } catch (e) {}
        }
    }
    if (cancelled) { pClose(); restoreSource(); app.userInteractionLevel = oldUI; alert("Cancelled. Nothing was changed."); return; }

    // ---------- report numbers ----------
    var perLayer = {}, sample = {}, nReplaced = 0, replSamples = [], mixed = [], z, g;
    for (z = 0; z < plan.length; z++) {
        var P = plan[z];
        if (P.steps.length) { nReplaced++; if (replSamples.length < 30) replSamples.push(String(P.tf.contents).replace(/[\r\n\u0003]+/g, " / ") + "  ->  " + P.finalText.replace(/[\r\n\u0003]+/g, " / ")); }
        if (P.order.length > 1 && mixed.length < 30) mixed.push(P.finalText.replace(/[\r\n\u0003]+/g, " / ") + "  =>  " + P.order.join(" + "));
        for (g = 0; g < P.order.length; g++) {
            var gname = P.order[g];
            perLayer[gname] = (perLayer[gname] || 0) + 1;
            if (!sample[gname]) sample[gname] = [];
            var tx = P.groups[gname].texts.join(" / ");
            if (sample[gname].length < 25) { var dup = false, q; for (q = 0; q < sample[gname].length; q++) if (sample[gname][q] === tx) dup = true; if (!dup) sample[gname].push(tx); }
        }
    }
    var nMixed = 0; for (z = 0; z < plan.length; z++) { if (plan[z].order.length > 1) nMixed++; }
    var rep = "Text organizer report\n=====================\nText frames analysed: " + plan.length +
              "\nFrames with replaced words: " + nReplaced + "\nMixed frames (lines belong to different layers): " + nMixed +
              (SETTINGS.SPLIT_MIXED_FRAMES ? " (will be split)" : " (not split - moved by first line)") +
              "\nSkipped (inside clipped/transparent groups): " + skippedClip + "\nEmpty frames: " + emptyFrames + "\n\nTarget layers:\n";
    var names = []; for (var nm in perLayer) names.push(nm); names.sort();
    for (z = 0; z < names.length; z++) rep += "  " + names[z] + ": " + perLayer[names[z]] + (layerVisible[names[z]] === false ? "   [switched off]" : "") + "\n    " + sample[names[z]].join(" | ") + "\n";
    if (replSamples.length) rep += "\nReplacements:\n  " + replSamples.join("\n  ") + "\n";
    if (mixed.length) rep += "\nMixed frames:\n  " + mixed.join("\n  ") + "\n";
    function writeReport(extra) {
        if (!SETTINGS.WRITE_REPORT) return;
        try { var f = new File(Folder.desktop + "/Plan_text_report.txt"); f.encoding = "UTF-8"; f.open("w"); f.write(rep + (extra || "")); f.close(); } catch (e) {}
    }
    if (SETTINGS.DRY_RUN) {
        writeReport(""); pClose(); restoreSource(); app.userInteractionLevel = oldUI;
        alert("DRY RUN - nothing changed.\n\nText frames: " + plan.length + "\nWith replaced words: " + nReplaced + "\nMixed frames: " + nMixed +
              "\nTarget layers: " + names.length + "\n\nFull report: Desktop/Plan_text_report.txt");
        return;
    }

    // =====================================================================
    //  APPLY
    // =====================================================================
    var layerCache = {}, createdNames = [];
    function getLayer(name) {
        if (layerCache[name]) return layerCache[name];
        var ly = null, a;
        for (a = 0; a < doc.layers.length; a++) { if (doc.layers[a].name === name) { ly = doc.layers[a]; break; } }
        if (!ly) { ly = doc.layers.add(); ly.name = name; createdNames.push(name); }
        try { ly.locked = false; ly.visible = true; } catch (e) {}
        layerCache[name] = ly;
        return ly;
    }
    function moveTo(item, layer) {
        try { item.move(layer, ElementPlacement.PLACEATBEGINNING); return true; }
        catch (e) {
            try { var lk = item.locked; item.locked = false; item.move(layer, ElementPlacement.PLACEATBEGINNING); item.locked = lk; return true; } catch (e2) { return false; }
        }
    }
    var moved = 0, replacedDone = 0, splitDone = 0, splitFailed = 0, failed = 0, replFailed = 0;
    var t1 = new Date().getTime();
    cancelled = false;
    for (z = 0; z < plan.length; z++) {
        if ((z & 31) === 0) { pSet("Applying", z, plan.length, t1); if (pCancel()) { cancelled = true; break; } }
        var PL = plan[z], tf2 = PL.tf;
        try {
            if (PL.steps.length) { if (applyReplacements(tf2, PL.steps, PL.finalText)) replacedDone++; else replFailed++; }
            if (!PL.order.length) continue;
            if (PL.order.length === 1 || !SETTINGS.SPLIT_MIXED_FRAMES) {
                var tl = getLayer(PL.order[0]);
                if (PL.srcName !== PL.order[0]) { if (moveTo(tf2, tl)) moved++; else failed++; }
                continue;
            }
            // ---- split a mixed frame: one duplicate per target layer, other lines blanked ----
            var cur = String(tf2.contents), curUnits = splitUnits(cur), dups = [], okSplit = (curUnits.length === PL.nUnits), gi, ui, rg;
            if (okSplit) {
                try {
                    for (gi = 0; gi < PL.order.length; gi++) {
                        var grp = PL.groups[PL.order[gi]], dup = tf2.duplicate();
                        dups.push(dup);
                        var keep = {}; for (ui = 0; ui < grp.units.length; ui++) keep[grp.units[ui]] = true;
                        var dUnits = splitUnits(String(dup.contents));
                        if (dUnits.length !== PL.nUnits) throw "unit mismatch";
                        for (ui = dUnits.length - 1; ui >= 0; ui--) {
                            if (keep[ui]) continue;
                            rg = dup.textRange; rg.end = dUnits[ui].e; rg.start = dUnits[ui].s; rg.contents = "";
                        }
                    }
                } catch (eSplit) { okSplit = false; }
            }
            if (okSplit) {
                for (gi = 0; gi < dups.length; gi++) { if (!moveTo(dups[gi], getLayer(PL.order[gi]))) failed++; else moved++; }
                moveTo(tf2, getLayer(SETTINGS.ORIGINALS_LAYER));
                splitDone++;
            } else {
                for (gi = 0; gi < dups.length; gi++) { try { dups[gi].remove(); } catch (e3) {} }
                splitFailed++;
                if (PL.srcName !== PL.order[0]) { if (moveTo(tf2, getLayer(PL.order[0]))) moved++; else failed++; }
            }
        } catch (eFrame) { failed++; }
    }

    // layer visibility
    var origL = null;
    for (var c2 = 0; c2 < doc.layers.length; c2++) { if (doc.layers[c2].name === SETTINGS.ORIGINALS_LAYER) origL = doc.layers[c2]; }
    if (origL) { try { origL.visible = false; } catch (e) {} }
    for (var ln in layerVisible) { if (layerVisible[ln] === false && layerCache[ln]) { try { layerCache[ln].visible = false; } catch (e) {} } }
    restoreSource();
    var sec = Math.round((new Date().getTime() - t0) / 1000);
    writeReport("\nMoved: " + moved + "  replaced: " + replacedDone + "  split: " + splitDone + "  split failed: " + splitFailed +
                "  failed: " + failed + "  replace failed: " + replFailed + (cancelled ? "  (CANCELLED)" : "") + "\nTime: " + sec + " s\n");
    pClose();
    app.userInteractionLevel = oldUI;
    app.redraw();
    alert((cancelled ? "CANCELLED.\n" : "Done.\n") + "Frames moved: " + moved + "\nFrames with replaced words: " + replacedDone +
          "\nMixed frames split: " + splitDone + (splitFailed ? "  (could not split: " + splitFailed + ")" : "") +
          (failed || replFailed ? "\nProblems: " + (failed + replFailed) : "") +
          "\nTime: " + sec + " s\nReport: Desktop/Plan_text_report.txt");
})();
