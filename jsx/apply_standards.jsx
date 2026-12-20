#target illustrator

(function () {
    var DEFAULT_SPACING = 0;

    if (app.documents.length === 0) {
        var noDocMsg = "Open a document first.";
        return JSON.stringify({ ok: false, error: noDocMsg, message: noDocMsg, log: [noDocMsg] });
    }

    var doc = app.activeDocument;
    var T0 = new Date().getTime();

    function trimStr(v) {
        return String(v === undefined || v === null ? "" : v).replace(/^\s+|\s+$/g, "");
    }

    function normalizeToken(s) {
        return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function jsonEscape(str) {
        return String(str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n");
    }

    function parseJsonSafe(raw) {
        if (!raw) return null;
        if (typeof raw === "object") return raw;
        if (typeof raw === "string") {
            var s = trimStr(raw);
            if (!s) return null;
            try {
                if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
                    return JSON.parse(s);
                }
            } catch (e1) {}
            try {
                return eval("(" + s + ")");
            } catch (e2) {}
        }
        return null;
    }

    // Prefers the payload object that actually carries the panel data
    // (standards / spacing) instead of returning the first object found.
    function readExternalPayload() {
        var payloadNames = ["VG_PAYLOAD", "panelPayload", "vgPayload", "scriptPayload", "payload", "inputPayload"];
        var fallback = null;
        for (var i = 0; i < payloadNames.length; i++) {
            var name = payloadNames[i];
            var parsed = null;
            try {
                if (typeof $.global !== "undefined" && typeof $.global[name] !== "undefined") {
                    parsed = parseJsonSafe($.global[name]);
                }
            } catch (e1) {}
            if (!parsed) {
                try {
                    parsed = parseJsonSafe(eval(name));
                } catch (e2) {}
            }
            if (parsed && typeof parsed === "object") {
                if (parsed.standards || typeof parsed.verticalSpacingPt !== "undefined") {
                    return parsed;
                }
                if (!fallback) fallback = parsed;
            }
        }
        return fallback || {};
    }

    function extractSpacing(payloadObj) {
        var candidates = [];

        if (payloadObj && typeof payloadObj === "object") {
            if (typeof payloadObj.verticalSpacingPt !== "undefined") candidates.push({ val: payloadObj.verticalSpacingPt, label: "Vertical Spacing Input" });
            if (typeof payloadObj.spacingPt !== "undefined") candidates.push({ val: payloadObj.spacingPt, label: "Vertical Spacing Input" });
            if (typeof payloadObj.panelInput !== "undefined") candidates.push({ val: payloadObj.panelInput, label: "Vertical Spacing Input" });
            if (typeof payloadObj.spacing !== "undefined") candidates.push({ val: payloadObj.spacing, label: "Vertical Spacing Input" });
            if (payloadObj.align && typeof payloadObj.align.spacingPt !== "undefined") {
                candidates.push({ val: payloadObj.align.spacingPt, label: "Vertical Spacing Input" });
            }
        }

        var directNames = ["verticalSpacingPt", "spacingPt", "panelInput", "alignSpacing"];
        for (var j = 0; j < directNames.length; j++) {
            var dName = directNames[j];
            try {
                if (typeof $.global !== "undefined" && typeof $.global[dName] !== "undefined") {
                    candidates.push({ val: $.global[dName], label: "Vertical Spacing Input" });
                }
            } catch (e1) {}
            try {
                var dVal = eval(dName);
                if (typeof dVal !== "undefined") {
                    candidates.push({ val: dVal, label: "Vertical Spacing Input" });
                }
            } catch (e2) {}
        }

        for (var k = 0; k < candidates.length; k++) {
            var c = candidates[k];
            if (c.val === null || typeof c.val === "undefined") continue;
            var str = trimStr(c.val);
            if (!str || str === "-" || str === ".") continue;
            var num = Number(str);
            if (!isNaN(num) && isFinite(num)) {
                return {
                    spacing: num,
                    source: c.label + " (" + num + "pt)"
                };
            }
        }

        return {
            spacing: DEFAULT_SPACING,
            source: "Default (" + DEFAULT_SPACING + "pt)"
        };
    }

    var incoming = readExternalPayload() || {};
    var stdIn = incoming.standards || {};

    function pickSpec(key, defaultLayer, defaultSize, defaultFont) {
        var entry = stdIn[key] || {};
        var sz = parseFloat(entry.sizePt);
        var fam = trimStr(stdIn.fontFamily) || trimStr(entry.fontName);
        var sty = trimStr(stdIn.fontStyle) || trimStr(entry.fontStyle);
        var ln = trimStr(entry.layerName);
        return {
            key: key,
            layerName: ln || defaultLayer,
            sizePt: (isFinite(sz) && sz > 0) ? sz : defaultSize,
            fontName: fam || defaultFont,
            fontStyle: sty || "Regular"
        };
    }

    var specs = [
        pickSpec("rooms", "Room Names", 10, "Garamond"),
        pickSpec("dimensions", "Dimensions", 8, "Garamond"),
        pickSpec("ceiling", "Ceiling Height", 6, "Garamond"),
        pickSpec("small", "Small", 5, "Garamond")
    ];

    function findLayer(layers, name) {
        for (var i = 0; i < layers.length; i++) {
            if (layers[i].name === name) return layers[i];
            if (layers[i].layers && layers[i].layers.length) {
                var sub = findLayer(layers[i].layers, name);
                if (sub) return sub;
            }
        }
        return null;
    }

    function collectTextFramesInLayer(layer, out) {
        if (!layer) return;
        var tfs = layer.textFrames;
        for (var i = 0; i < tfs.length; i++) {
            out.push(tfs[i]);
        }
        if (layer.layers && layer.layers.length) {
            for (var j = 0; j < layer.layers.length; j++) {
                collectTextFramesInLayer(layer.layers[j], out);
            }
        }
    }

    var FONT_CACHE = {};
    function resolveTextFont(fontName, fontStyle) {
        var raw = trimStr(fontName) || "Garamond";
        var styleWanted = normalizeToken(fontStyle) || "regular";
        var cacheKey = raw + "|" + styleWanted;
        if (FONT_CACHE.hasOwnProperty(cacheKey)) return FONT_CACHE[cacheKey];

        var t = normalizeToken(raw);
        var wantBold = (styleWanted === "bold");
        var wantItalic = (styleWanted === "italic" || styleWanted === "oblique");
        var wantNarrow = (styleWanted === "narrow" || styleWanted === "condensed");

        var bestFont = null;
        var bestScore = -1;

        for (var i = 0; i < app.textFonts.length; i++) {
            var f = app.textFonts[i];
            try {
                var nPs = normalizeToken(f.name);
                var nFam = normalizeToken(f.family);
                var nStyle = normalizeToken(f.style);
                var combo = nStyle + "|" + nPs;

                var isBold = (combo.indexOf("bold") !== -1 || combo.indexOf("black") !== -1 ||
                              combo.indexOf("heavy") !== -1 || combo.indexOf("semibold") !== -1 ||
                              combo.indexOf("demi") !== -1);
                var isItalic = (combo.indexOf("italic") !== -1 || combo.indexOf("oblique") !== -1);
                var isNarrowFont = (nFam.indexOf("narrow") !== -1 || nFam.indexOf("condensed") !== -1 ||
                                    combo.indexOf("narrow") !== -1 || combo.indexOf("condensed") !== -1);
                var isLight = (combo.indexOf("light") !== -1 || combo.indexOf("thin") !== -1);
                var famBase = nFam.replace(/narrow|condensed/g, "");

                var score = 0;

                if (wantNarrow) {
                    if (!isNarrowFont) continue;
                    if (famBase === t) score = 95;
                    else if (famBase.indexOf(t) === 0) score = 70;
                    else continue;
                    if (isBold || isItalic) score -= 30;
                } else {
                    if (isNarrowFont) continue;
                    if (nFam === t) score = 90;
                    else if (nFam.indexOf(t) === 0) score = 65;
                    else if (nPs.indexOf(t) === 0) score = 55;
                    else if (nFam.indexOf(t) !== -1) score = 45;
                    else continue;

                    if (wantBold) {
                        score += (isBold && !isItalic) ? 10 : -30;
                    } else if (wantItalic) {
                        score += (isItalic && !isBold) ? 10 : -30;
                    } else {
                        score += (!isBold && !isItalic) ? 10 : -30;
                    }
                }
                if (isLight) score -= 15;

                if (score > bestScore) {
                    bestScore = score;
                    bestFont = f;
                }
            } catch (eScan) {}
        }

        var result = (bestScore >= 40) ? bestFont : null;
        FONT_CACHE[cacheKey] = result;
        return result;
    }

    function applyFontAndSize(tf, fontObj, sizePt) {
        var appliedFont = false;
        tf.textRange.characterAttributes.size = sizePt;

        if (fontObj) {
            try {
                tf.textRange.characterAttributes.textFont = fontObj;
                appliedFont = true;
            } catch (eRange) {}

            try {
                for (var p = 0; p < tf.paragraphs.length; p++) {
                    tf.paragraphs[p].characterAttributes.size = sizePt;
                    tf.paragraphs[p].characterAttributes.textFont = fontObj;
                    appliedFont = true;
                }
            } catch (ePara) {}
        }

        return appliedFont;
    }

    var initialSelection = [];
    if (doc.selection && doc.selection.length > 0) {
        for (var initIdx = 0; initIdx < doc.selection.length; initIdx++) {
            initialSelection.push(doc.selection[initIdx]);
        }
    }

    var LSTATE = [];
    function openLayers(layers) {
        for (var i = 0; i < layers.length; i++) {
            var L = layers[i];
            LSTATE.push([L, L.locked, L.visible]);
            L.locked = false;
            L.visible = true;
            if (L.layers && L.layers.length) openLayers(L.layers);
        }
    }

    function restoreLayers() {
        for (var i = LSTATE.length - 1; i >= 0; i--) {
            try {
                LSTATE[i][0].visible = LSTATE[i][2];
                LSTATE[i][0].locked = LSTATE[i][1];
            } catch (e) {}
        }
    }

    openLayers(doc.layers);

    var logLines = [];
    var totalUpdated = 0;
    var totalSelected = 0;

    for (var s = 0; s < specs.length; s++) {
        var sp = specs[s];
        var layerObj = findLayer(doc.layers, sp.layerName);
        if (!layerObj) {
            logLines.push(sp.layerName + ": layer not found (0 frames)");
            continue;
        }

        var frames = [];
        collectTextFramesInLayer(layerObj, frames);
        totalSelected += frames.length;

        var fontObj = resolveTextFont(sp.fontName, sp.fontStyle);
        var updatedInLayer = 0;
        var fontWarnings = 0;

        doc.selection = null;
        for (var k = 0; k < frames.length; k++) {
            var tf = frames[k];
            var wasLocked = false;
            try {
                if (!tf || tf.typename !== "TextFrame" || !tf.parent) continue;
                wasLocked = tf.locked;
                if (wasLocked) tf.locked = false;
                tf.selected = true;

                var oldPos = tf.position;
                var okFont = applyFontAndSize(tf, fontObj, sp.sizePt);
                if (!okFont) fontWarnings++;

                tf.position = oldPos;
                if (wasLocked) tf.locked = true;
                updatedInLayer++;
            } catch (eTf) {}
        }

        totalUpdated += updatedInLayer;
        var detail = sp.layerName + ": selected " + frames.length + ", updated " + updatedInLayer +
            " -> " + sp.sizePt + "pt, font=" + (fontObj ? fontObj.name : sp.fontName + " " + sp.fontStyle);
        if (!fontObj) {
            detail += " [font not found: " + sp.fontName + " " + sp.fontStyle + "]";
        } else if (fontWarnings > 0) {
            detail += " [font warning on " + fontWarnings + " frame(s)]";
        }
        logLines.push(detail);
    }

    doc.selection = null;
    var validSelected = [];
    for (var r = 0; r < initialSelection.length; r++) {
        try {
            var selItem = initialSelection[r];
            if (selItem && selItem.parent) {
                selItem.selected = true;
                validSelected.push(selItem);
            }
        } catch (eSel) {}
    }

    var spInfo = extractSpacing(incoming);
    var spacing = spInfo.spacing;
    var spacingSource = spInfo.source;
    var alignedCount = 0;

    if (validSelected.length >= 2) {
        var objects = [];
        for (var i = 0; i < validSelected.length; i++) {
            var item = validSelected[i];
            var b = item.visibleBounds;
            objects.push({
                item: item,
                bounds: b,
                width: b[2] - b[0],
                height: b[1] - b[3]
            });
        }

        objects.sort(function (a, b) {
            return b.bounds[1] - a.bounds[1];
        });

        var baseObj = objects[0];
        var targetCenterX = (baseObj.bounds[0] + baseObj.bounds[2]) / 2;
        var currentBottomY = baseObj.bounds[3];

        for (var idx = 1; idx < objects.length; idx++) {
            var currObj = objects[idx];
            var cb = currObj.bounds;

            var currCenterX = (cb[0] + cb[2]) / 2;
            var shiftX = targetCenterX - currCenterX;

            var targetTopY = currentBottomY - spacing;
            var shiftY = targetTopY - cb[1];

            currObj.item.translate(shiftX, shiftY);

            var updatedBounds = currObj.item.visibleBounds;
            currentBottomY = updatedBounds[3];
        }

        alignedCount = objects.length;
        logLines.push("Vertical align: aligned " + alignedCount + " selected objects (" + spacing + " pt, " + spacingSource + ")");
    } else {
        logLines.push("Vertical align: skipped (select at least 2 objects; spacing=" + spacing + " pt, " + spacingSource + ")");
    }

    try {
        app.redraw();
    } catch (eRedraw) {}

    restoreLayers();

    var elapsed = ((new Date().getTime() - T0) / 1000).toFixed(2);
    var summary = "Applied standards to " + totalUpdated + " of " + totalSelected +
        " text frames" + (alignedCount >= 2 ? " and aligned " + alignedCount + " objects (" + spacing + " pt)" : "") +
        " in " + elapsed + "s.";
    var fullLog = [summary].concat(logLines);

    var jsonParts = [];
    for (var p = 0; p < fullLog.length; p++) {
        jsonParts.push('"' + jsonEscape(fullLog[p]) + '"');
    }

    return '{"ok":true,"message":"' + jsonEscape(summary) + '","summary":"' + jsonEscape(summary) + '","log":[' + jsonParts.join(",") + ']}';
})();
