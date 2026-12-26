#target illustrator
// sort_text_layers.jsx - fast layer-by-layer text sorter (handles grouped texts).
// Scans doc.textFrames with an O(1) library lookup, ignores non-library texts,
// and only unlocks/moves layers that actually have matches.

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

    // ---------- O(1) library lookup + max length guard ----------
    var LAYER_NAMES = {
        rooms: "Room Names",
        rooms2: "Room Names 2",
        dimensions: "Dimensions",
        ceiling: "Ceiling Height",
        small: "Small"
    };

    var byLibText = {};
    var maxLibLen = 24;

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

    // Fast pre-checked dimension matcher (only runs if short & starts with 0-9)
    var DIM_RE = /^\d+(?:\.\d+)?\s*(?:'|ft\.?)(?:\s*-?\s*\d+(?:\.\d+)?\s*(?:"|in\.?))?(?:\s*[x×]\s*\d+(?:\.\d+)?\s*(?:'|ft\.?)(?:\s*-?\s*\d+(?:\.\d+)?\s*(?:"|in\.?))?)?$/i;
    function isDimensionFast(raw) {
        if (raw.length > 24) return false;
        var c = raw.charCodeAt(0);
        if (c < 48 || c > 57) return false;
        var s = raw.replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"').replace(/[\r\n]+/g, " ");
        return DIM_RE.test(s);
    }

    // ---------- target layer cache (created lazily) ----------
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

    // ---------- 1. Fast read-only scan: bucket matches by source layer ----------
    var frames = doc.textFrames;
    var total = frames.length;
    var buckets = {};      // layerNameNorm -> { layer, items: [{ tf, key, targetName }] }
    var bucketOrder = [];
    var already = 0, skipped = 0;

    for (var i = 0; i < total; i++) {
        var tf = frames[i];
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
        var srcLayer = tf.layer;
        var srcNameNorm = srcLayer ? normKey(srcLayer.name) : "";
        if (srcNameNorm === normKey(targetName)) {
            already++;
            continue;
        }

        if (!buckets[srcNameNorm]) {
            buckets[srcNameNorm] = { layer: srcLayer, items: [] };
            bucketOrder.push(srcNameNorm);
        }
        buckets[srcNameNorm].items.push({ tf: tf, key: key, targetName: targetName });
    }

    // ---------- 2. Move layer by layer (only unlock touched layers/groups) ----------
    function unlockChain(layer, saved) {
        var L = layer, hop = 0;
        while (L && L.typename === "Layer" && hop < 8) {
            saved.push([L, L.locked, L.visible]);
            if (L.locked) L.locked = false;
            if (!L.visible) L.visible = true;
            L = L.parent;
            hop++;
        }
    }
    function unlockParentGroups(item, savedGroups) {
        var p = item.parent, hop = 0;
        while (p && p.typename === "GroupItem" && hop < 12) {
            if (p.locked) {
                savedGroups.push(p);
                p.locked = false;
            }
            p = p.parent;
            hop++;
        }
    }

    var counts = { rooms: 0, rooms2: 0, dimensions: 0, ceiling: 0, small: 0 };
    var moved = 0, failed = 0;

    for (var bi = 0; bi < bucketOrder.length; bi++) {
        var b = buckets[bucketOrder[bi]];
        var savedLayers = [];
        if (b.layer) unlockChain(b.layer, savedLayers);

        var touchedTargets = {};
        for (var qi = 0; qi < b.items.length; qi++) {
            var entry = b.items[qi];
            var tfMove = entry.tf;
            var wasTfLocked = false;
            var savedGroups = [];
            try {
                var dest = getOrCreateLayer(entry.targetName);
                var dKey = normKey(dest.name);
                if (!touchedTargets[dKey]) {
                    touchedTargets[dKey] = true;
                    unlockChain(dest, savedLayers);
                }

                unlockParentGroups(tfMove, savedGroups);
                if (tfMove.locked) { wasTfLocked = true; tfMove.locked = false; }

                tfMove.move(dest, ElementPlacement.PLACEATBEGINNING);

                if (wasTfLocked) tfMove.locked = true;
                for (var g = 0; g < savedGroups.length; g++) savedGroups[g].locked = true;

                counts[entry.key]++;
                moved++;
            } catch (eM) {
                failed++;
                try { if (wasTfLocked) tfMove.locked = true; } catch (e1) {}
                for (var g2 = 0; g2 < savedGroups.length; g2++) { try { savedGroups[g2].locked = true; } catch (e2) {} }
            }
        }

        // Restore only the layers touched for this bucket
        for (var si = savedLayers.length - 1; si >= 0; si--) {
            try {
                savedLayers[si][0].visible = savedLayers[si][2];
                savedLayers[si][0].locked = savedLayers[si][1];
            } catch (eR) {}
        }
    }

    try { app.redraw(); } catch (eRd) {}

    // ---------- report ----------
    var secs = ((new Date().getTime() - T0) / 1000).toFixed(2);
    var log = [
        "Layers with matches: " + bucketOrder.length,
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

    var msg = "Moved " + moved + " text(s) from " + bucketOrder.length + " layer(s) in " + secs + "s" + (failed ? " (" + failed + " failed)" : "") + ".";
    return result(true, msg, [msg].concat(log));
})();
