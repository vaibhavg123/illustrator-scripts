#target illustrator
// split_two_lines.jsx - converts matching 1-line texts into 2-line texts using the panel's 2-Line library.
// Library entry formats (one per line, case-insensitive match):
//   Great /n Room                  -> matches "Great Room", replaces with "Great\rRoom"
//   Great Room = Great /n Room     -> matches "Great Room", replaces with "Great\rRoom"
// Both "/n" and "\n" are accepted as line-break markers.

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
    var RAW_LIB = LIBS ? String(LIBS.twoLines || "") : "";
    if (!RAW_LIB.replace(/^\s+|\s+$/g, "")) {
        var noLib = "2-Line Texts library is empty.";
        return result(false, noLib, [noLib]);
    }

    function normKey(s) {
        return String(s || "")
            .replace(/[\r\n]+/g, " ")
            .replace(/^\s+|\s+$/g, "")
            .replace(/\s+/g, " ")
            .toLowerCase();
    }

    function toIllustratorLines(s) {
        // Convert "/n" or "\n" (with optional surrounding spaces) into Illustrator's "\r"
        return String(s || "")
            .replace(/\s*(?:\/n|\\n)\s*/gi, "\r")
            .replace(/^\s+|\s+$/g, "");
    }

    // ---------- build O(1) lookup ----------
    var map = {};
    var maxLen = 0;
    var lines = RAW_LIB.split(/\r\n|\r|\n/), i, ln, eq, findStr, repStr, nk;
    for (i = 0; i < lines.length; i++) {
        ln = lines[i].replace(/^\s+|\s+$/g, "");
        if (!ln || ln.charAt(0) === "#") continue;
        eq = ln.indexOf("=");
        if (eq !== -1) {
            findStr = ln.slice(0, eq);
            repStr = toIllustratorLines(ln.slice(eq + 1));
        } else {
            repStr = toIllustratorLines(ln);
            findStr = repStr.replace(/\r+/g, " ");
        }
        nk = normKey(findStr);
        if (!nk || !repStr || repStr.indexOf("\r") === -1) continue;
        map[nk] = repStr;
        if (nk.length + 6 > maxLen) maxLen = nk.length + 6;
    }

    // ---------- 1. Fast read-only scan ----------
    var frames = doc.textFrames;
    var total = frames.length;
    var matches = [];
    var alreadyMulti = 0, skipped = 0;

    for (i = 0; i < total; i++) {
        var tf = frames[i];
        var raw = "";
        try { raw = tf.contents; } catch (eC) { skipped++; continue; }

        if (!raw || raw.length > maxLen) { skipped++; continue; }
        if (raw.indexOf("\r") !== -1 || raw.indexOf("\n") !== -1) { alreadyMulti++; continue; }

        var key = normKey(raw);
        if (map[key]) {
            matches.push({ tf: tf, replacement: map[key] });
        } else {
            skipped++;
        }
    }

    // ---------- 2. Apply only to matched frames ----------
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
            if (p.locked) { savedGroups.push(p); p.locked = false; }
            p = p.parent;
            hop++;
        }
    }

    var updated = 0, failed = 0;
    for (i = 0; i < matches.length; i++) {
        var m = matches[i];
        var tf2 = m.tf;
        var savedLayers = [];
        var savedGroups = [];
        var wasLocked = false;
        try {
            if (tf2.layer) unlockChain(tf2.layer, savedLayers);
            unlockParentGroups(tf2, savedGroups);
            if (tf2.locked) { wasLocked = true; tf2.locked = false; }

            tf2.contents = m.replacement;
            updated++;
        } catch (eU) {
            failed++;
        } finally {
            try { if (wasLocked) tf2.locked = true; } catch (e1) {}
            for (var g = 0; g < savedGroups.length; g++) { try { savedGroups[g].locked = true; } catch (e2) {} }
            for (var s = savedLayers.length - 1; s >= 0; s--) {
                try {
                    savedLayers[s][0].visible = savedLayers[s][2];
                    savedLayers[s][0].locked = savedLayers[s][1];
                } catch (e3) {}
            }
        }
    }

    try { app.redraw(); } catch (eRd) {}

    var secs = ((new Date().getTime() - T0) / 1000).toFixed(2);
    var log = [
        "Converted to 2 lines: " + updated,
        "Already multiline: " + alreadyMulti,
        "Skipped (not in library): " + skipped
    ];
    if (failed) log.push("Failed: " + failed);
    log.push("Time: " + secs + " s");

    var msg = "Converted " + updated + " text(s) to 2 lines in " + secs + "s" + (failed ? " (" + failed + " failed)" : "") + ".";
    return result(true, msg, [msg].concat(log));
})();
