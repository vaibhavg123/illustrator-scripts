#target illustrator
// apply_standards.jsx - applies the panel's text standards in ONE pass over all text frames.
//   per layer / library : size (pt), font family, font style, leading (pt), underline on/off
//   all texts           : horizontal scale %, vertical scale %   (common properties)
// Layers handled: Room Names, Room Names 2 (secondary), Dimensions, Ceiling Height, Small.
// Everything comes from the panel payload (payload.standards.*, payload.common, payload.libraries).

(function () {
    function jsonEscape(str) {
        return String(str).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n");
    }
    function result(ok, message, log) {
        var parts = [], i;
        for (i = 0; i < log.length; i++) parts.push('"' + jsonEscape(log[i]) + '"');
        return '{"ok":' + (ok ? "true" : "false") + ',"message":"' + jsonEscape(message) + '","summary":"' + jsonEscape(message) + '","log":[' + parts.join(",") + ']}';
    }
    if (app.documents.length === 0) {
        var noDoc = "Open a document first.";
        if (typeof alert === "function") alert(noDoc);
        return result(false, noDoc, [noDoc]);
    }

    var doc = app.activeDocument;
    var T0 = new Date().getTime();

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
    var PAYLOAD = readPayload();
    var STD = (PAYLOAD && PAYLOAD.standards) ? PAYLOAD.standards : null;
    if (!STD) {
        var noStd = "No standards received from the panel - press Apply Standards in the panel.";
        return result(false, noStd, [noStd]);
    }

    // ---------- helpers ----------
    function normKey(s) {
        return String(s || "").replace(/^\s+|\s+$/g, "").replace(/\s+/g, " ").toLowerCase();
    }
    function num(v) {
        var n = Number(v);
        return (v !== null && v !== undefined && v !== "" && isFinite(n)) ? n : null;
    }

    // ---------- settings from the panel ----------
    var KEYS = ["rooms", "rooms2", "dimensions", "ceiling", "small"];
    var LABEL = { rooms: "Room Names", rooms2: "Room Names 2", dimensions: "Dimensions", ceiling: "Ceiling Height", small: "Small" };

    var byKey = {}, byLayer = {}, counts = {}, k, st, entry;
    for (k = 0; k < KEYS.length; k++) {
        st = STD[KEYS[k]];
        if (!st || !st.layerName) continue;
        entry = {
            key: KEYS[k],
            size: num(st.sizePt),
            fontName: st.fontName ? String(st.fontName) : "",
            fontStyle: st.fontStyle ? String(st.fontStyle) : "Regular",
            leading: num(st.leadingPt),                       // null = leave leading alone
            underline: (st.underline === true || st.underline === "true")
        };
        byKey[KEYS[k]] = entry;
        byLayer[normKey(st.layerName)] = entry;
        counts[KEYS[k]] = 0;
    }
    var COMMON = (PAYLOAD && PAYLOAD.common) ? PAYLOAD.common : {};
    var HSCALE = num(COMMON.horizontalScale), VSCALE = num(COMMON.verticalScale);

    // ---------- libraries from the panel (fallback when text is not on a standard layer) ----------
    var LIBS = (PAYLOAD && PAYLOAD.libraries) ? PAYLOAD.libraries : {};
    var byLibText = {};
    function indexLibrary(rawText, stdKey) {
        if (!rawText || !byKey[stdKey]) return;
        var lines = String(rawText).split(/\r\n|\r|\n/), i, ln, eq, left, right, nk;
        for (i = 0; i < lines.length; i++) {
            ln = lines[i].replace(/^\s+|\s+$/g, "");
            if (!ln || ln.charAt(0) === "#") continue;
            eq = ln.indexOf("=");
            if (eq !== -1) {
                left = normKey(ln.slice(0, eq));
                right = normKey(ln.slice(eq + 1));
                if (left && !byLibText[left]) byLibText[left] = byKey[stdKey];
                if (right && !byLibText[right]) byLibText[right] = byKey[stdKey];
            } else {
                nk = normKey(ln);
                if (nk && !byLibText[nk]) byLibText[nk] = byKey[stdKey];
            }
        }
    }
    indexLibrary(LIBS.rooms, "rooms");
    indexLibrary(LIBS.rooms2, "rooms2");
    indexLibrary(LIBS.ceiling, "ceiling");
    indexLibrary(LIBS.small, "small");

    // ---------- fonts: one lookup table, built lazily ----------
    var fontIndex = null, fontCache = {}, fontWarn = {};
    function buildFontIndex() {
        fontIndex = {};
        var tf = app.textFonts, n = tf.length, i, f, fam, sty;
        for (i = 0; i < n; i++) {
            try {
                f = tf[i]; fam = String(f.family).toLowerCase(); sty = String(f.style).toLowerCase();
                fontIndex[fam + "|" + sty] = f;
                if (!fontIndex[fam + "|*"]) fontIndex[fam + "|*"] = f;
            } catch (eF) {}
        }
    }
    function resolveFont(family, style) {
        var ck = family + "|" + style;
        if (fontCache.hasOwnProperty(ck)) return fontCache[ck];
        if (!fontIndex) buildFontIndex();
        var fam = family.toLowerCase(), sty = style.toLowerCase();
        var f = fontIndex[fam + "|" + sty] || null, note = "";
        if (!f && sty !== "regular") { f = fontIndex[fam + "|regular"] || null; if (f) note = "style not installed, used Regular"; }
        if (!f) { f = fontIndex[fam + "|*"] || null; if (f) note = "style not installed, used " + f.style; }
        if (!f) { try { f = app.textFonts.getByName(family.replace(/\s+/g, "") + "-" + style.replace(/\s+/g, "")); } catch (eN) { f = null; } }
        fontCache[ck] = f;
        if (!f) fontWarn[ck] = "font not found, left unchanged";
        else if (note) fontWarn[ck] = note;
        return f;
    }

    // ---------- layers: unlock/show once, restore at the end ----------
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
        for (var i = LSTATE.length - 1; i >= 0; i--) {
            try { LSTATE[i][0].visible = LSTATE[i][2]; LSTATE[i][0].locked = LSTATE[i][1]; } catch (eR) {}
        }
    }
    function stdFor(tf) {
        // 1. Match by layer name (case-insensitive)
        var L = tf.layer, hop = 0, ln;
        while (L && L.typename === "Layer" && hop < 6) {
            ln = normKey(L.name);
            if (byLayer[ln]) return { std: byLayer[ln], via: "layer" };
            L = L.parent; hop++;
        }
        // 2. Fallback: match by text content against panel libraries
        var txt = normKey(tf.contents);
        if (txt && byLibText[txt]) return { std: byLibText[txt], via: "library" };
        return null;
    }

    // ---------- one pass ----------
    openLayers(doc.layers);
    var frames = doc.textFrames, n = frames.length, i2, tf2, match, std, ca;
    var applied = 0, viaLayer = 0, viaLib = 0, failed = 0, scaled = 0, missingFont = 0;
    for (i2 = 0; i2 < n; i2++) {
        tf2 = frames[i2];
        var wasLocked = false;
        try {
            if (tf2.locked) { wasLocked = true; tf2.locked = false; }
            ca = tf2.textRange.characterAttributes;
            match = stdFor(tf2);
            std = match ? match.std : null;
            if (std) {
                if (std.size !== null && std.size > 0) ca.size = std.size;
                if (std.fontName) {
                    var fnt = resolveFont(std.fontName, std.fontStyle);
                    if (fnt) ca.textFont = fnt; else missingFont++;
                }
                if (std.leading !== null && std.leading > 0) { ca.autoLeading = false; ca.leading = std.leading; }
                ca.underline = std.underline;
                counts[std.key]++;
                applied++;
                if (match.via === "library") viaLib++; else viaLayer++;
            }
            if (HSCALE !== null) ca.horizontalScale = HSCALE;
            if (VSCALE !== null) ca.verticalScale = VSCALE;
            if (HSCALE !== null || VSCALE !== null) scaled++;
            if (wasLocked) tf2.locked = true;
        } catch (eT) {
            failed++;
            try { if (wasLocked) tf2.locked = true; } catch (eL) {}
        }
    }
    restoreLayers();
    try { app.redraw(); } catch (eRd) {}

    // ---------- report ----------
    var secs = ((new Date().getTime() - T0) / 1000).toFixed(2), log = [], fk;
    for (k = 0; k < KEYS.length; k++) {
        st = STD[KEYS[k]];
        if (!st || !st.layerName) continue;
        var s2 = byKey[KEYS[k]];
        log.push(LABEL[KEYS[k]] + " (\"" + st.layerName + "\"): " + counts[KEYS[k]] + " text(s) - " +
            (s2.size !== null ? s2.size + " pt, " : "") + (s2.fontName ? s2.fontName + " " + s2.fontStyle + ", " : "") +
            "leading " + (s2.leading !== null ? s2.leading + " pt" : "unchanged") + ", underline " + (s2.underline ? "on" : "off"));
    }
    log.push("Matched: " + viaLayer + " by layer, " + viaLib + " by library.");
    log.push("All texts: horizontal scale " + (HSCALE !== null ? HSCALE + "%" : "unchanged") + ", vertical scale " + (VSCALE !== null ? VSCALE + "%" : "unchanged") + " (" + scaled + " frames)");
    for (fk in fontWarn) log.push("WARNING: " + fk.replace("|", " / ") + " - " + fontWarn[fk]);
    if (failed) log.push("Failed frames: " + failed);
    log.push("Time: " + secs + " s");
    var message = "Standards applied to " + applied + " text(s) (" + viaLayer + " by layer, " + viaLib + " by library); scale applied to " + scaled + " frame(s) in " + secs + "s" + (failed ? " (" + failed + " failed)" : "") + ".";
    return result(true, message, [message].concat(log));
})();
