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

    function readExternalPayload() {
        var payloadNames = ["VG_PAYLOAD", "panelPayload", "vgPayload", "scriptPayload", "payload", "inputPayload"];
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
                return parsed;
            }
        }
        return {};
    }

    function extractSpacing(payloadObj) {
        var candidates = [];

        if (payloadObj && typeof payloadObj === "object") {
            if (typeof payloadObj.spacingPt !== "undefined") candidates.push({ val: payloadObj.spacingPt, label: "Panel Input" });
            if (typeof payloadObj.panelInput !== "undefined") candidates.push({ val: payloadObj.panelInput, label: "Panel Input" });
            if (typeof payloadObj.spacing !== "undefined") candidates.push({ val: payloadObj.spacing, label: "Panel Input" });
            if (payloadObj.align && typeof payloadObj.align.spacingPt !== "undefined") {
                candidates.push({ val: payloadObj.align.spacingPt, label: "Panel Input" });
            }
        }

        var directNames = ["spacingPt", "panelInput", "alignSpacing"];
        for (var j = 0; j < directNames.length; j++) {
            var dName = directNames[j];
            try {
                if (typeof $.global !== "undefined" && typeof $.global[dName] !== "undefined") {
                    candidates.push({ val: $.global[dName], label: "Panel Input" });
                }
            } catch (e1) {}
            try {
                var dVal = eval(dName);
                if (typeof dVal !== "undefined") {
                    candidates.push({ val: dVal, label: "Panel Input" });
                }
            } catch (e2) {}
        }

        for (var k = 0; k < candidates.length; k++) {
            var c = candidates[k];
            if (c.val === null || typeof c.val === "undefined") continue;
            var str = trimStr(c.val);
            if (!str) continue;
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
        var fn = trimStr(entry.fontName);
        var ln = trimStr(entry.layerName);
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
        var target = trimStr(fontName) || "Arial";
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

    // Snapshot selection and layer states before modifying layers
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

    // Restore selection and run vertical alignment on selected objects (if 2+ selected)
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
            var b = item.visibleBounds; // [left, top, right, bottom]
            objects.push({
                item: item,
                bounds: b,
                width: b[2] - b[0],
                height: b[1] - b[3]
            });
        }

        // Sort top-to-bottom (Illustrator Y increases upward)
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
