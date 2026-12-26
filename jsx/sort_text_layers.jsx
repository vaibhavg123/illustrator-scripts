#target illustrator
// sort_text_layers.jsx - fast layer-by-layer text sorter using panel libraries.
// Scans only layers that contain textFrames, skips texts not in the libraries,
// and moves matched texts layer by layer.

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
    var LIBS = (PAYLOAD && PAYLOAD.libraries) ? PAYLOAD.libraries : null;
    if (!LIBS) {
        var noLib = "No libraries received from the panel.";
        return result(false, noLib, [noLib]);
    }

    function normKey(s) {
        return String(s || "")
            .replace(/[\r\n]+/g, " ")
            .replace(/^\s+|\s+$/g, "")
            .replace(/\s+/g, " ")
            .toLowerCase();
    }

    // ---------- build O(1) library lookup + max length guard ----------
    var LAYER_NAMES = {
        rooms: "Room Names",
        rooms2: "Room Names 2",
        dimensions: "Dimensions",
        ceiling: "Ceiling Height",
        small: "Small"
    };

    var byLibText = {};
    var maxLibLen = 24; // covers short dimension strings too

    function addKey(nk, key) {
        if (!nk || byLibText[nk]) return;
        byLibText[nk] = key;
        if (nk.length + 6 > maxLibLen) maxLibLen = nk.length + 6;
    }

    function indexLibrary(rawText, key) {
        if (!rawText) return;
        var lines = String(rawText).split(/\r\n|\r|\n/), i, ln, eq;
        for (i = 0; i < lines.length; i++) {
            ln = lines[i].replace(/^\s+|\s+$/g, "");
            if (!ln || ln.charAt(0) === "#") continue;
            eq = ln.indexOf("=");
            if (eq !== -1) {
                addKey(normKey(ln.slice(0, eq)), key);
                addKey(normKey(ln.slice(eq + 1)), key);
            } else {
                addKey(normKey(ln), key);
            }
        }
    }

    indexLibrary(LIBS.rooms, "rooms");
    indexLibrary(LIBS.rooms2, "rooms2");
    indexLibrary(LIBS.ceiling, "ceiling");
    indexLibrary(LIBS.small, "small");

    // Fast pre-checked dimension matcher (only runs if text is short & starts with a digit)
    var DIM_RE = /^\d+(?:\.\d+)?\s*(?:'|ft\.?)(?:\s*-?\s*\d+(?:\.\d+)?\s*(?:"|in\.?))?(?:\s*[x×]\s*\d+(?:\.\d+)?\s*(?:'|ft\.?)(?:\s*-?\s*\d+(?:\.\d+)?\s*(?:"|in\.?))?)?$/i;
    function isDimensionFast(raw) {
        if (raw.length > 24) return false;
        var c = raw.charCodeAt(0);
        if (c < 48 || c > 57) return false; // must start with 0-9
        var s = raw.replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"').replace(/[\r\n]+/g, " ");
        return DIM_RE.test(s);
    }

    // ---------- target layer cache (created lazily only when needed) ----------
    var targetLayerCache = {};
    function getOrCreateLayer(name) {
        var want = normKey(name);
        if (targetLayerCache[want]) return targetLayerCache[want];
        var i, L;
        for (i = 0; i < doc.layers.length; i++) {
            L = doc.layers[i];
            if (normKey(L.name) === want) {
                targetLayerCache[want] = L;
                return L;
            }
        }
        L = doc.layers.add();
        L.name = name;
        targetLayerCache[want] = L;
        return L;
    }

    // ---------- collect all layers (flat list) so we process strictly layer by layer ----------
    var allLayers = [];
    function collectLayers(layers) {
        for (var i = 0; i < layers.length; i++) {
            var L = layers[i];
            allLayers.push(L);
            if (L.layers.length) collectLayers(L.layers);
        }
    }
    collectLayers(doc.layers);

    var counts = { rooms: 0, rooms2: 0, dimensions: 0, ceiling: 0, small: 0 };
    var layersScanned = 0, already = 0, skipped = 0, moved = 0, failed = 0;

    // ---------- layer-by-layer scan & move ----------
    for (var li = 0; li < allLayers.length; li++) {
        var srcLayer = allLayers[li];
        var tfs = srcLayer.textFrames;
        var tfCount = tfs.length;
        if (tfCount === 0) continue; // skip non-text layers completely

        layersScanned++;
        var srcLayerNorm = normKey(srcLayer.name);

        // 1. Scan this layer's texts and queue only exact matches that need moving
        var queue = []; // [{ tf, key, targetName }]
        for (var ti = 0; ti < tfCount; ti++) {
            var tf = tfs[ti];
            var raw = "";
            try { raw = tf.contents; } catch (eC) { skipped++; continue; }

            if (!raw || raw.length > maxLibLen) {
                skipped++;
                continue;
            }

            var nk = normKey(raw);
            var key = byLibText[nk] || null;
            if (!key && isDimensionFast(nk)) key = "dimensions";

            if (!key) {
                skipped++;
                continue;
            }

            var targetName = LAYER_NAMES[key];
            if (srcLayerNorm === normKey(targetName)) {
                already++;
                continue;
            }

            queue.push({ tf: tf, key: key, targetName: targetName });
        }

        if (queue.length === 0) continue;

        // 2. Move queued texts from this layer (unlock only this source layer & needed target layers)
        var srcWasLocked = srcLayer.locked;
        var srcWasVisible = srcLayer.visible;
        if (srcWasLocked) srcLayer.locked = false;
        if (!srcWasVisible) srcLayer.visible = true;

        var touchedTargets = {};
        for (var qi = 0; qi < queue.length; qi++) {
            var item = queue[qi];
            var tfMove = item.tf;
            var wasTfLocked = false;
            try {
                var dest = getOrCreateLayer(item.targetName);
                var dKey = normKey(dest.name);
                if (!touchedTargets[dKey]) {
                    touchedTargets[dKey] = [dest, dest.locked, dest.visible];
                    if (dest.locked) dest.locked = false;
                    if (!dest.visible) dest.visible = true;
                }
                if (tfMove.locked) { wasTfLocked = true; tfMove.locked = false; }
                tfMove.move(dest, ElementPlacement.PLACEATBEGINNING);
                if (wasTfLocked) tfMove.locked = true;

                counts[item.key]++;
                moved++;
            } catch (eM) {
                failed++;
                try { if (wasTfLocked) tfMove.locked = true; } catch (eL) {}
            }
        }

        // Restore source & target layer states for this layer
        for (var tk in touchedTargets) {
            try {
                touchedTargets[tk][0].visible = touchedTargets[tk][2];
                touchedTargets[tk][0].locked = touchedTargets[tk][1];
            } catch (eR1) {}
        }
        try {
            srcLayer.visible = srcWasVisible;
            srcLayer.locked = srcWasLocked;
        } catch (eR2) {}
    }

    try { app.redraw(); } catch (eRd) {}

    // ---------- report ----------
    var secs = ((new Date().getTime() - T0) / 1000).toFixed(2);
    var log = [
        "Layers with text scanned: " + layersScanned,
        "Room Names: " + counts.rooms + " moved",
        "Room Names 2: " + counts.rooms2 + " moved",
        "Dimensions: " + counts.dimensions + " moved",
        "Ceiling Height: " + counts.ceiling + " moved",
        "Small: " + counts.small + " moved",
        "Already on target layer: " + already,
        "Skipped (not in library): " + skipped
    ];
    if (failed) log.push("Failed: " + failed);
    log.push("Time: " + secs + " s");

    var msg = "Moved " + moved + " text(s) across " + layersScanned + " text layer(s) in " + secs + "s" + (failed ? " (" + failed + " failed)" : "") + ".";
    return result(true, msg, [msg].concat(log));
})();
