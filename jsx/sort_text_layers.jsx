#target illustrator
// sort_text_layers.jsx - moves text frames to their appropriate layers using the panel libraries:
//   Room Names, Room Names 2, Ceiling Height, Small (from payload.libraries)
//   Dimensions (pattern match, e.g. 12'-6" x 14'-0", 10' x 12', 9'-6")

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

    // ---------- index libraries (matches both Find and Replace sides) ----------
    var LAYER_NAMES = {
        rooms: "Room Names",
        rooms2: "Room Names 2",
        dimensions: "Dimensions",
        ceiling: "Ceiling Height",
        small: "Small"
    };

    var byLibText = {};
    function indexLibrary(rawText, key) {
        if (!rawText) return;
        var lines = String(rawText).split(/\r\n|\r|\n/), i, ln, eq, left, right, nk;
        for (i = 0; i < lines.length; i++) {
            ln = lines[i].replace(/^\s+|\s+$/g, "");
            if (!ln || ln.charAt(0) === "#") continue;
            eq = ln.indexOf("=");
            if (eq !== -1) {
                left = normKey(ln.slice(0, eq));
                right = normKey(ln.slice(eq + 1));
                if (left && !byLibText[left]) byLibText[left] = key;
                if (right && !byLibText[right]) byLibText[right] = key;
            } else {
                nk = normKey(ln);
                if (nk && !byLibText[nk]) byLibText[nk] = key;
            }
        }
    }

    indexLibrary(LIBS.rooms, "rooms");
    indexLibrary(LIBS.rooms2, "rooms2");
    indexLibrary(LIBS.ceiling, "ceiling");
    indexLibrary(LIBS.small, "small");

    // ---------- dimension detector ----------
    // Matches e.g. 12'-6" x 14'-0", 12' x 14', 12'-6" X 14', 12'-6", 12.5' x 10.5'
    var DIM_RE = /^\s*\d+(?:\.\d+)?\s*(?:'|ft\.?)(?:\s*-?\s*\d+(?:\.\d+)?\s*(?:"|in\.?))?(?:\s*[x×]\s*\d+(?:\.\d+)?\s*(?:'|ft\.?)(?:\s*-?\s*\d+(?:\.\d+)?\s*(?:"|in\.?))?)?\s*$/i;
    function isDimensionText(raw) {
        var s = String(raw || "").replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"').replace(/[\r\n]+/g, " ");
        return DIM_RE.test(s);
    }

    function classify(tf) {
        var raw = tf.contents;
        var nk = normKey(raw);
        if (!nk) return null;
        if (byLibText[nk]) return byLibText[nk];
        if (isDimensionText(raw)) return "dimensions";
        return null;
    }

    // ---------- layers: unlock/show once, get/create target layers, restore ----------
    var LSTATE = [];
    function openLayers(layers) {
        for (var i = 0; i < layers.length; i++) {
            var L = layers[i];
            LSTATE.push([L, L.locked, L.visible]);
            L.locked = false;
            L.visible = true;
            if (L.layers.length) openLayers(L.layers);
        }
    }
    function restoreLayers() {
        for (var i = LSTATE.length - 1; i >= 0; i--) {
            try { LSTATE[i][0].visible = LSTATE[i][2]; LSTATE[i][0].locked = LSTATE[i][1]; } catch (eR) {}
        }
    }

    var targetLayerCache = {};
    function getOrCreateLayer(name) {
        var want = normKey(name);
        if (targetLayerCache[want]) return targetLayerCache[want];
        var i, L;
        for (i = 0; i < doc.layers.length; i++) {
            L = doc.layers[i];
            if (normKey(L.name) === want) {
                L.locked = false;
                L.visible = true;
                targetLayerCache[want] = L;
                return L;
            }
        }
        L = doc.layers.add();
        L.name = name;
        targetLayerCache[want] = L;
        return L;
    }

    // ---------- move pass (snapshot array first so moving doesn't shift indices) ----------
    openLayers(doc.layers);
    var snapshot = [], i;
    for (i = 0; i < doc.textFrames.length; i++) snapshot.push(doc.textFrames[i]);

    var counts = { rooms: 0, rooms2: 0, dimensions: 0, ceiling: 0, small: 0 };
    var already = 0, unmatched = 0, failed = 0, moved = 0;

    for (i = 0; i < snapshot.length; i++) {
        var tf = snapshot[i];
        var wasLocked = false;
        try {
            var key = classify(tf);
            if (!key) { unmatched++; continue; }

            var targetName = LAYER_NAMES[key];
            if (tf.layer && normKey(tf.layer.name) === normKey(targetName)) {
                already++;
                continue;
            }

            if (tf.locked) { wasLocked = true; tf.locked = false; }
            var dest = getOrCreateLayer(targetName);
            tf.move(dest, ElementPlacement.PLACEATBEGINNING);
            if (wasLocked) tf.locked = true;

            counts[key]++;
            moved++;
        } catch (eM) {
            failed++;
            try { if (wasLocked) tf.locked = true; } catch (eL) {}
        }
    }

    restoreLayers();
    try { app.redraw(); } catch (eRd) {}

    // ---------- report ----------
    var secs = ((new Date().getTime() - T0) / 1000).toFixed(2);
    var log = [
        "Room Names: " + counts.rooms + " moved",
        "Room Names 2: " + counts.rooms2 + " moved",
        "Dimensions: " + counts.dimensions + " moved",
        "Ceiling Height: " + counts.ceiling + " moved",
        "Small: " + counts.small + " moved",
        "Already on target layer: " + already,
        "Unmatched (left in place): " + unmatched
    ];
    if (failed) log.push("Failed: " + failed);
    log.push("Time: " + secs + " s");

    var msg = "Moved " + moved + " text(s) to target layers in " + secs + "s" + (failed ? " (" + failed + " failed)" : "") + ".";
    return result(true, msg, [msg].concat(log));
})();
