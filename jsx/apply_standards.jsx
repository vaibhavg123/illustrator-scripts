#target illustrator

(function () {
    if (app.documents.length === 0) {
        var noDocMsg = "Open a document first.";
        return JSON.stringify({ ok: false, error: noDocMsg, message: noDocMsg, log: [noDocMsg] });
    }

    var doc = app.activeDocument;
    var T0 = new Date().getTime();

    function jsonEscape(str) {
        return String(str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n");
    }

    function readExternalPayload() {
        try {
            if (typeof $.global !== "undefined" && $.global.VG_PAYLOAD) {
                if (typeof $.global.VG_PAYLOAD === "string") {
                    return eval("(" + $.global.VG_PAYLOAD + ")");
                }
                return $.global.VG_PAYLOAD;
            }
        } catch (e) {}
        return {};
    }

    var incoming = readExternalPayload() || {};
    var mode = String(incoming.mode || "standards");

    function centerParagraphKeepPos(item) {
        if (!item || item.typename !== "TextFrame") return false;
        var wasLocked = false;
        try {
            wasLocked = item.locked;
            if (wasLocked) item.locked = false;
            var savedPos = item.position;
            item.textRange.justification = Justification.CENTER;
            item.position = savedPos;
            if (wasLocked) item.locked = true;
            return true;
        } catch (e) {
            try { item.locked = wasLocked; } catch (e2) {}
            return false;
        }
    }

    function runAlignCenter() {
        var sel = doc.selection;
        if (!sel || sel.length < 2) {
            var warnMsg = "Select at least TWO text objects.";
            return JSON.stringify({ ok: false, error: warnMsg, message: warnMsg, log: [warnMsg] });
        }

        var panelInput;
        if (incoming.spacing !== undefined && incoming.spacing !== null) {
            panelInput = incoming.spacing;
        } else if (incoming.panelInput !== undefined && incoming.panelInput !== null) {
            panelInput = incoming.panelInput;
        } else if (typeof $.global !== "undefined" && typeof $.global.panelInput !== "undefined") {
            panelInput = $.global.panelInput;
        }

        // Robust check for panelInput (handles empty strings, undefined, and numbers)
        var spacing;
        var spacingSource;

        if (typeof panelInput === "undefined" || panelInput === null || String(panelInput).replace(/\s+/g, "") === "") {
            spacing = 0; // Default fallback value requested (-1pt)
            spacingSource = "Default (-1pt)";
        } else {
            spacing = Number(panelInput);
            if (isNaN(spacing)) {
                spacing = -1;
                spacingSource = "Default (-1pt)";
            } else {
                spacingSource = "Panel Input (" + spacing + "pt)";
            }
        }

        // Collect each object's bounds
        var objects = [];
        for (var i = 0; i < sel.length; i++) {
            var b = sel[i].visibleBounds; // [left, top, right, bottom]
            objects.push({
                item: sel[i],
                bounds: b,
                width: b[2] - b[0],
                height: b[1] - b[3]
            });
        }

        // Sort from top to bottom (Illustrator Y increases upward, so higher top bounds come first)
        objects.sort(function (a, b) {
            return b.bounds[1] - a.bounds[1];
        });

        // Use the topmost object's horizontal center as the alignment anchor
        var baseObj = objects[0];
        var centeredCount = 0;
        if (centerParagraphKeepPos(baseObj.item)) {
            centeredCount++;
            baseObj.bounds = baseObj.item.visibleBounds;
        }
        var targetCenterX = (baseObj.bounds[0] + baseObj.bounds[2]) / 2;

        // Keep track of the bottom Y of the previous object in the stack
        var currentBottomY = baseObj.bounds[3];

        // Process all subsequent objects sequentially (supports 3, 4, 5+ objects)
        for (var j = 1; j < objects.length; j++) {
            var currObj = objects[j];
            var cb = currObj.bounds;

            // --- Center horizontally relative to the topmost object ---
            var currCenterX = (cb[0] + cb[2]) / 2;
            var shiftX = targetCenterX - currCenterX;

            // --- Vertical spacing ---
            var targetTopY = currentBottomY - spacing;
            var shiftY = targetTopY - cb[1];

            // Apply translation to the current object
            currObj.item.translate(shiftX, shiftY);

            // Center paragraph justification while keeping the newly aligned position
            if (centerParagraphKeepPos(currObj.item)) {
                centeredCount++;
            }

            // Update currentBottomY based on the newly translated/centered object's bottom bounds for the next item
            var updatedBounds = currObj.item.visibleBounds;
            currentBottomY = updatedBounds[3];
        }

        var elapsed = ((new Date().getTime() - T0) / 1000).toFixed(2);
        var summary = "Successfully aligned V " + objects.length + " text objects (" + centeredCount + " centered)! Applied Spacing: " + spacing + " pt (" + spacingSource + ") in " + elapsed + "s.";
        var logLines = [
            summary,
            "Objects aligned: " + objects.length,
            "Paragraphs centered (position preserved): " + centeredCount,
            "Applied Spacing: " + spacing + " pt",
            "Source: " + spacingSource
        ];

        var jsonParts = [];
        for (var k = 0; k < logLines.length; k++) {
            jsonParts.push('"' + jsonEscape(logLines[k]) + '"');
        }

        return '{"ok":true,"message":"' + jsonEscape(summary) + '","summary":"' + jsonEscape(summary) + '","log":[' + jsonParts.join(",") + ']}';
    }

    if (mode === "align") {
        return runAlignCenter();
    }

    // ---- Apply Standards mode ----
    var stdIn = incoming.standards || {};

    function pickSpec(key, defaultLayer, defaultSize, defaultFont) {
        var entry = stdIn[key] || {};
        var sz = parseFloat(entry.sizePt);
        var fn = (entry.fontName !== undefined && entry.fontName !== null)
            ? String(entry.fontName).replace(/^\s+|\s+$/g, "")
            : "";
        var ln = (entry.layerName !== undefined && entry.layerName !== null)
            ? String(entry.layerName).replace(/^\s+|\s+$/g, "")
            : "";
        return {
            key: key,
            layerName: ln || defaultLayer,
            sizePt: (isFinite(sz) && sz > 0) ? sz : defaultSize,
            fontName: fn || defaultFont
        };
    }

    var specs = [
        pickSpec("rooms", "Room Names", 10, "Arial"),
        pickSpec("dimensions", "Dimensions", 8, "Arial"),
        pickSpec("ceiling", "Ceiling Height", 6, "Arial"),
        pickSpec("small", "Small", 5, "Arial")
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

    function resolveTextFont(fontName) {
        var target = String(fontName || "Arial").replace(/^\s+|\s+$/g, "");
        var lower = target.toLowerCase();
        var candidates = [
            target,
            target.replace(/\s+/g, "") + "-Regular",
            target.replace(/\s+/g, "") + "MT",
            target.replace(/\s+/g, "")
        ];

        for (var c = 0; c < candidates.length; c++) {
            try {
                var tfnt = app.textFonts.getByName(candidates[c]);
                if (tfnt) return tfnt;
            } catch (e1) {}
        }

        for (var i = 0; i < app.textFonts.length; i++) {
            var f = app.textFonts[i];
            try {
                var nm = String(f.name || "").toLowerCase();
                var fam = String(f.family || "").toLowerCase();
                if (nm === lower || fam === lower || nm.indexOf(lower) === 0 || fam.indexOf(lower) === 0) {
                    return f;
                }
            } catch (e2) {}
        }
        return null;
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

        var fontObj = resolveTextFont(sp.fontName);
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
                tf.textRange.characterAttributes.size = sp.sizePt;

                if (fontObj) {
                    try {
                        tf.textRange.characterAttributes.textFont = fontObj;
                    } catch (eFont) {
                        fontWarnings++;
                    }
                } else {
                    fontWarnings++;
                }

                tf.position = oldPos;
                if (wasLocked) tf.locked = true;
                updatedInLayer++;
            } catch (eTf) {}
        }

        totalUpdated += updatedInLayer;
        var detail = sp.layerName + ": selected " + frames.length + ", updated " + updatedInLayer +
            " -> " + sp.sizePt + "pt, " + (fontObj ? fontObj.name : sp.fontName);
        if (fontWarnings > 0 && !fontObj) {
            detail += " [font fallback: " + sp.fontName + " not matched]";
        }
        logLines.push(detail);
    }

    doc.selection = null;
    restoreLayers();

    var elapsed = ((new Date().getTime() - T0) / 1000).toFixed(2);
    var summary = "Applied standards to " + totalUpdated + " of " + totalSelected +
        " text frames across 4 layers in " + elapsed + "s.";
    var fullLog = [summary].concat(logLines);

    var jsonParts = [];
    for (var i = 0; i < fullLog.length; i++) {
        jsonParts.push('"' + jsonEscape(fullLog[i]) + '"');
    }

    return '{"ok":true,"message":"' + jsonEscape(summary) + '","summary":"' + jsonEscape(summary) + '","log":[' + jsonParts.join(",") + ']}';
})();
