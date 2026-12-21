#target illustrator
// apply_standards.jsx - applies the panel's text standards in ONE pass over all text frames.
//   per layer  : size (pt), font family, font style, leading (pt), underline on/off
//   all texts  : horizontal scale %, vertical scale %   (common properties)
// Layers handled: Room Names, Room Names 2 (secondary), Dimensions, Ceiling Height, Small.
// Everything comes from the panel payload (payload.standards.* and payload.common).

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

    // ---------- settings from the panel ----------
    var KEYS = ["rooms", "rooms2", "dimensions", "ceiling", "small"];
    var LABEL = { rooms: "Room Names", rooms2: "Room Names 2", dimensions: "Dimensions", ceiling: "Ceiling Height", small: "Small" };
    function num(v) { var n = Number(v); return (v !== null && v !== undefined && v !== "" && isFinite(n)) ? n : null; }

    var byLayer = {}, counts = {}, k, st;
    for (k = 0; k < KEYS.length; k++) {
        st = STD[KEYS[k]];
        if (!st || !st.layerName) continue;
        byLayer[String(st.layerName)] = {
            key: KEYS[k],
            size: num(st.sizePt),
            fontName: st.fontName ? String(st.fontName) : "",
            fontStyle: st.fontStyle ? String(st.fontStyle) : "Regular",
            leading: num(st.leadingPt),                       // null = leave leading alone
            underline: (st.underline === true || st.underline === "true")
        };
        counts[KEYS[k]] = 0;
    }
    var COMMON = (PAYLOAD && PAYLOAD.common) ? PAYLOAD.common : {};
    var HSCALE = num(COMMON.horizontalScale), VSCALE = num(COMMON.verticalScale);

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
        if (!f && sty !== "regular") { f = fontIndex[fam + "|regular"] || null; if (f) note = "style not installed, used Regular"; }   // style missing: fall back to Regular
        if (!f) { f = fontIndex[fam + "|*"] || null; if (f) note = "style not installed, used " + f.style; }                           // any style of the family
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
        for (var i = LSTATE.length - 1; i >= 0; i--) { try { LSTATE[i][0].visible = LSTATE[i][2]; LSTATE[i][0].locked = LSTATE[i][1]; } catch (eR) {} }
    }
    function stdFor(tf) {                                    // the frame's layer, or a parent layer, decides the standard
        var L = tf.layer, hop = 0;
        while (L && L.typename === "Layer" && hop < 6) {
            if (byLayer[L.name]) return byLayer[L.name];
            L = L.parent; hop++;
        }
        return null;
    }

    // ---------- one pass ----------
    openLayers(doc.layers);
    var frames = doc.textFrames, n = frames.length, i2, tf2, std, ca, applied = 0, failed = 0, scaled = 0, missingFont = 0;
    for (i2 = 0; i2 < n; i2++) {
        tf2 = frames[i2];
        var wasLocked = false;
        try {
            if (tf2.locked) { wasLocked = true; tf2.locked = false; }
            ca = tf2.textRange.characterAttributes;
            std = stdFor(tf2);
            if (std) {
                if (std.size !== null && std.size > 0) ca.size = std.size;
                if (std.fontName) {
                    var fnt = resolveFont(std.fontName, std.fontStyle);
                    if (fnt) ca.textFont = fnt; else missingFont++;
                }
                if (std.leading !== null && std.leading > 0) { ca.autoLeading = false; ca.leading = std.leading; }
                ca.underline = std.underline;
                counts[std.key]++;
            }
            if (HSCALE !== null) ca.horizontalScale = HSCALE;
            if (VSCALE !== null) ca.verticalScale = VSCALE;
            if (HSCALE !== null || VSCALE !== null) scaled++;
            if (std) applied++;
            if (wasLocked) tf2.locked = true;
        } catch (eT) {
            failed++;
            try { if (wasLocked) tf2.locked = true; } catch (eL) {}
        }
    }
    restoreLayers();
    try { app.redraw(); } catch (eRd) {}

    // ---------- report ----------
    var secs = ((new Date().getTime() - T0) / 1000).toFixed(2), log = [], fk, parts = [];
    for (k = 0; k < KEYS.length; k++) {
        st = STD[KEYS[k]];
        if (!st || !st.layerName) continue;
        var s2 = byLayer[st.layerName];
        log.push(LABEL[KEYS[k]] + " (\"" + st.layerName + "\"): " + counts[KEYS[k]] + " text(s) - " +
            (s2.size !== null ? s2.size + " pt, " : "") + (s2.fontName ? s2.fontName + " " + s2.fontStyle + ", " : "") +
            "leading " + (s2.leading !== null ? s2.leading + " pt" : "unchanged") + ", underline " + (s2.underline ? "on" : "off"));
        parts.push(counts[KEYS[k]]);
    }
    log.push("All texts: horizontal scale " + (HSCALE !== null ? HSCALE + "%" : "unchanged") + ", vertical scale " + (VSCALE !== null ? VSCALE + "%" : "unchanged") + " (" + scaled + " frames)");
    for (fk in fontWarn) log.push("WARNING: " + fk.replace("|", " / ") + " - " + fontWarn[fk]);
    if (failed) log.push("Failed frames: " + failed);
    log.push("Time: " + secs + " s");
    var message = "Standards applied to " + applied + " text(s) on the standard layers; scale applied to " + scaled + " frame(s) in " + secs + "s" + (failed ? " (" + failed + " failed)" : "") + ".";
    return result(true, message, [message].concat(log));
})();
