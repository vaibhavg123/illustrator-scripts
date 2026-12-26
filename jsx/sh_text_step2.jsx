#target illustrator
// sh_combine_and_center.jsx - combines 2, 3, 4+ line split text frames
// ONLY on the Room Names layer, strictly matching the panel's Room Names library,
// and center-aligns text frames without shifting their position.

(function () {
    if (app.documents.length === 0) {
        var noDocMsg = "Open a document first.";
        if (typeof alert === "function") alert(noDocMsg);
        return '{"ok":false,"error":"' + noDocMsg + '","message":"' + noDocMsg + '","log":["' + noDocMsg + '"]}';
    }

    var doc = app.activeDocument;
    var T0 = new Date().getTime();

    var hasPanelBridge = (typeof window !== "undefined" && window.VGTools) ||
        (typeof $.global !== "undefined" && $.global.VGTools);

    var CFG = {
        LAYER_ROOMS: "Room Names",        // matched case-insensitively; overridden by panel standards.rooms.layerName if set
        DRY_RUN: false,                   // true = only count, change nothing
        SILENT: !!hasPanelBridge,         // true = no final alert when run from panel
        SHOW_PROGRESS: true,              // true = show live ScriptUI progress palette
        KEEP_CASE: true,                  // BED 4 -> BEDROOM 4 (follows the case style of the original)
        MAX_TEXT_LEN: 80,                 // longer texts are skipped before matching
        PAIR_MAX_GAP_FACTOR: 2.0,         // split labels: max gap = factor x frame size
        PAIR_MAX_DIST_PT: 120,            // max center-to-center distance (pt) between consecutive split frames
        ALLOW_VERTICAL_PAIR: true,        // also pair rotated/vertical or side-by-side split label frames
        JOIN_SPLIT_PAIRS: true,           // true = join nearby split room chains into the first frame
        KEEP_TWO_LINE_BREAK: true,        // true = join split lines with "\r" to keep multiline layout
        REMOVE_MERGED_SECOND_FRAME: true, // true = remove extra frames after joining (false = clear text)
        CENTER_ALL_TEXT_AT_END: true,     // true = center-justify text frames without moving position
        CENTER_ONLY_JOINED_TEXT: false    // false = all frames in Room Names layer; true = only joined frames
    };

    // ======================= live progress palette =======================
    var PROG = (function () {
        var win = null, lblLayer = null, lblStep = null, bar = null, lblStats = null;
        var lastTick = 0;

        function init(totalLayers) {
            if (!CFG.SHOW_PROGRESS || typeof Window === "undefined") return;
            try {
                win = new Window("palette", "Combine & Center Text — Processing");
                win.orientation = "column";
                win.alignChildren = ["fill", "top"];
                win.margins = 14;
                win.spacing = 6;
                win.preferredSize.width = 360;

                lblLayer = win.add("statictext", undefined, "Preparing layer...");
                lblStep = win.add("statictext", undefined, "Starting...");
                bar = win.add("progressbar", undefined, 0, Math.max(totalLayers, 1));
                bar.preferredSize.height = 14;
                lblStats = win.add("statictext", undefined, "Scanned: 0 | Joined: 0");

                win.center();
                win.show();
                win.update();
                lastTick = new Date().getTime();
            } catch (eWin) {
                win = null;
            }
        }

        function update(layerIdx, totalLayers, layerName, stepText, scanned, joined, force) {
            if (!win) return;
            var now = new Date().getTime();
            if (!force && (now - lastTick) < 120) return;
            lastTick = now;
            try {
                lblLayer.text = "Layer " + layerIdx + " / " + totalLayers + ": " + layerName;
                lblStep.text = stepText;
                bar.value = layerIdx;
                lblStats.text = "Scanned: " + scanned + " | Joined: " + joined;
                win.update();
            } catch (eUpd) {}
        }

        function note(label, i, total) {
            if (!win) return;
            var now = new Date().getTime();
            if ((now - lastTick) < 500) return;
            lastTick = now;
            try {
                lblStep.text = label + " " + (i + 1) + " / " + total + "...";
                win.update();
            } catch (eNote) {}
        }

        function close() {
            if (!win) return;
            try { win.close(); } catch (eCls) {}
            win = null;
        }

        return { init: init, update: update, note: note, close: close };
    })();

    // ======================= helpers =======================
    function norm(s) {
        return String(s)
            .replace(/[\u2018\u2019\u2032]/g, "'")
            .replace(/[\u201C\u201D\u2033]/g, '"')
            .replace(/''/g, '"')
            .replace(/[\u2013\u2014]/g, "-")
            .replace(/[\r\n\u0003\u2028\u2029\t]+/g, " ")
            .replace(/\s+/g, " ")
            .replace(/^\s+|\s+$/g, "");
    }

    function findLayerCI(layers, targetName) {
        var target = String(targetName).replace(/^\s+|\s+$/g, "").toLowerCase();
        for (var i = 0; i < layers.length; i++) {
            if (String(layers[i].name).replace(/^\s+|\s+$/g, "").toLowerCase() === target) {
                return layers[i];
            }
            if (layers[i].layers && layers[i].layers.length) {
                var sub = findLayerCI(layers[i].layers, targetName);
                if (sub) return sub;
            }
        }
        return null;
    }

    function openLayerTree(layer, stateArr) {
        stateArr.push([layer, layer.locked, layer.visible]);
        layer.locked = false;
        layer.visible = true;
        var subs = layer.layers, i;
        for (i = 0; i < subs.length; i++) {
            openLayerTree(subs[i], stateArr);
        }
    }

    function restoreLayerTree(stateArr) {
        for (var i = stateArr.length - 1; i >= 0; i--) {
            try {
                stateArr[i][0].visible = stateArr[i][2];
                stateArr[i][0].locked = stateArr[i][1];
            } catch (e) {}
        }
    }

    function collectFromGroup(grp, out) {
        var tfs = grp.textFrames, i, len = tfs.length;
        for (i = 0; i < len; i++) out.push(tfs[i]);
        var grps = grp.groupItems;
        len = grps.length;
        for (i = 0; i < len; i++) collectFromGroup(grps[i], out);
    }

    function collectLayerTextFrames(layer, out) {
        var tfs = layer.textFrames, i, len = tfs.length;
        for (i = 0; i < len; i++) out.push(tfs[i]);
        var grps = layer.groupItems;
        len = grps.length;
        for (i = 0; i < len; i++) collectFromGroup(grps[i], out);
        var subs = layer.layers;
        len = subs.length;
        for (i = 0; i < len; i++) collectLayerTextFrames(subs[i], out);
    }

    function styled(orig, rep) {
        if (!CFG.KEEP_CASE) return rep;
        var letters = orig.replace(/[^A-Za-z]/g, "");
        return (letters.length && orig === orig.toUpperCase()) ? rep.toUpperCase() : rep;
    }

    function centerTextFrames(targets) {
        var count = 0, i, len = targets.length, tf, oldPos, wasLocked, tr;
        if (CFG.DRY_RUN) {
            for (i = 0; i < len; i++) {
                if (targets[i] && targets[i].typename === "TextFrame" && targets[i].parent) count++;
            }
            return count;
        }
        for (i = 0; i < len; i++) {
            if ((i & 15) === 0) PROG.note("Centering text", i, len);
            tf = targets[i];
            try {
                if (!tf || tf.typename !== "TextFrame" || !tf.parent) continue;
                tr = tf.textRange;
                if (tr.justification === Justification.CENTER) { count++; continue; }
                wasLocked = tf.locked;
                if (wasLocked) tf.locked = false;
                oldPos = tf.position;
                tr.justification = Justification.CENTER;
                tf.position = oldPos;
                if (wasLocked) tf.locked = true;
                count++;
            } catch (eCenter) {}
        }
        return count;
    }

    function jsonEscape(str) {
        return String(str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n");
    }

    // ======================= libraries from panel payload =======================
    function readPayload() {
        var g = $.global, cand = [g.VG_PAYLOAD, g.panelPayload, g.vgPayload, g.scriptPayload], i, p;
        for (i = 0; i < cand.length; i++) {
            p = cand[i];
            if (!p) continue;
            if (typeof p === "string") {
                try { p = eval("(" + p + ")"); } catch (ePay) { continue; }
            }
            if (p && typeof p === "object") return p;
        }
        return null;
    }

    function libLines(v) {
        var out = [], k;
        if (v === null || v === undefined) return out;
        if (typeof v === "string") return v.split(/\r\n|\r|\n/);
        if (v.length !== undefined) { for (k = 0; k < v.length; k++) out.push(String(v[k])); }
        return out;
    }

    function parseLib(lines) {
        var out = [];
        for (var i = 0; i < lines.length; i++) {
            var ln = lines[i].replace(/^\s+|\s+$/g, "");
            if (ln === "" || ln.charAt(0) === "#") continue;
            var eq = ln.indexOf("="), f, rep = null;
            if (eq > -1) {
                f = ln.substring(0, eq);
                rep = ln.substring(eq + 1).replace(/^\s+|\s+$/g, "");
                if (rep === "") rep = null;
            } else {
                f = ln;
            }
            f = norm(f);
            if (f === "") continue;
            out.push({ find: f.toUpperCase(), words: f.toUpperCase().split(" "), rep: rep });
        }
        // Longest multi-word entries first so 3-4 line labels match before 2-line sub-phrases
        out.sort(function (a, b) { return b.words.length - a.words.length; });
        return out;
    }

    // Index every contiguous sub-phrase (1 to W-1 words) for 2, 3, 4+ line matching
    function buildPhraseMap(entries) {
        var pMap = {};
        for (var idx = 0; idx < entries.length; idx++) {
            var words = entries[idx].words;
            var wc = words.length;
            if (wc < 2) continue;
            for (var s = 0; s < wc; s++) {
                for (var e = s + 1; e <= wc; e++) {
                    if (s === 0 && e === wc) continue;
                    var phrase = words.slice(s, e).join(" ");
                    (pMap[phrase] = pMap[phrase] || []).push({ ei: idx, start: s, end: e });
                }
            }
        }
        return pMap;
    }

    var PAYLOAD = readPayload();
    if (PAYLOAD && PAYLOAD.standards && PAYLOAD.standards.rooms && PAYLOAD.standards.rooms.layerName) {
        CFG.LAYER_ROOMS = String(PAYLOAD.standards.rooms.layerName);
    }

    var LIBS = (PAYLOAD && PAYLOAD.libraries) ? PAYLOAD.libraries : null;
    var libWarn = LIBS ? "" : "No libraries received from the panel - Room Names library matching skipped.";

    var lib = LIBS ? parseLib(libLines(LIBS.rooms)) : [];
    var phraseMap = buildPhraseMap(lib);

    var roomsLayer = findLayerCI(doc.layers, CFG.LAYER_ROOMS);
    if (!roomsLayer) {
        var missingMsg = 'Layer "' + CFG.LAYER_ROOMS + '" not found.';
        if (!CFG.SILENT && typeof alert === "function") alert(missingMsg);
        return '{"ok":false,"error":"' + jsonEscape(missingMsg) + '","message":"' + jsonEscape(missingMsg) + '","log":["' + jsonEscape(missingMsg) + '"]}';
    }

    // ======================= split-label proximity & N-line chaining =======================
    function pairDistanceIfNear(up, lo, maxDistPt) {
        if (up.tf === lo.tf) return -1;
        var hasCap = (typeof maxDistPt === "number" && maxDistPt > 0);
        var uw = Math.max(up.r - up.l, 1), uh = Math.max(up.t - up.b, 1);
        var lw = Math.max(lo.r - lo.l, 1), lh = Math.max(lo.t - lo.b, 1);
        var ucx = (up.l + up.r) / 2, ucy = (up.t + up.b) / 2;
        var lcx = (lo.l + lo.r) / 2, lcy = (lo.t + lo.b) / 2;
        var gap = up.b - lo.t;
        var ddx = Math.abs(ucx - lcx);
        var ddy = Math.abs(ucy - lcy);
        var dist = Math.sqrt(ddx * ddx + ddy * ddy);

        if (hasCap && dist > maxDistPt) return -1;

        var stackedOk = (gap >= -uh * 0.5 && gap <= uh * CFG.PAIR_MAX_GAP_FACTOR && ddx <= Math.max(uw, lw) * 1.5);
        var vertOk = false;
        if (CFG.ALLOW_VERTICAL_PAIR) {
            var maxHSpread = Math.max(uw, lw) + Math.max(uh, lh) * (CFG.PAIR_MAX_GAP_FACTOR + 0.5);
            var maxVSpread = Math.max(uh, lh) + Math.max(uw, lw) * (CFG.PAIR_MAX_GAP_FACTOR + 0.5);
            vertOk = (ddx <= maxHSpread && ddy <= maxVSpread && (ddx + ddy) > 0);
        }
        return (stackedOk || vertOk) ? dist : -1;
    }

    function findChainsDFS(byStart, targetLen, maxDistPt, pos, chain, totalDist, allChains) {
        if (pos === targetLen) {
            if (chain.length >= 2) allChains.push({ segs: chain.slice(0), dist: totalDist });
            return;
        }
        var opts = byStart[pos];
        if (!opts) return;
        for (var oi = 0; oi < opts.length; oi++) {
            var seg = opts[oi];
            if (seg.bx.used) continue;
            var dup = false;
            for (var ci = 0; ci < chain.length; ci++) {
                if (chain[ci].bx === seg.bx) { dup = true; break; }
            }
            if (dup) continue;

            var stepDist = 0;
            if (chain.length > 0) {
                stepDist = pairDistanceIfNear(chain[chain.length - 1].bx, seg.bx, maxDistPt);
                if (stepDist < 0) continue;
            }
            chain.push(seg);
            findChainsDFS(byStart, targetLen, maxDistPt, seg.end, chain, totalDist + stepDist, allChains);
            chain.pop();
        }
    }

    function resolveMultilineChains(entryMap, entries, joinedHits, repCounter, joinCounter, maxDistPt, log) {
        var splitCount = 0;
        for (var ei = 0; ei < entries.length; ei++) {
            var byStart = entryMap[ei];
            if (!byStart || !byStart[0]) continue;
            var E = entries[ei];
            var allChains = [];

            findChainsDFS(byStart, E.words.length, maxDistPt, 0, [], 0, allChains);
            if (!allChains.length) continue;

            allChains.sort(function (a, b) { return a.dist - b.dist; });

            for (var chIdx = 0; chIdx < allChains.length; chIdx++) {
                var segs = allChains[chIdx].segs;
                var conflict = false, si;
                for (si = 0; si < segs.length; si++) {
                    if (segs[si].bx.used) { conflict = true; break; }
                }
                if (conflict) continue;

                for (si = 0; si < segs.length; si++) segs[si].bx.used = true;
                splitCount++;

                var firstTf = segs[0].bx.tf;
                if (CFG.JOIN_SPLIT_PAIRS) {
                    joinedHits.push(firstTf);
                    if (!CFG.DRY_RUN) {
                        try {
                            var sep = CFG.KEEP_TWO_LINE_BREAK ? "\r" : " ";
                            var origParts = [];
                            for (si = 0; si < segs.length; si++) origParts.push(segs[si].bx.s);
                            var origFull = origParts.join(" ");

                            if (E.rep) {
                                var styledRep = styled(origFull, E.rep);
                                var rw = styledRep.split(/\s+/);
                                if (CFG.KEEP_TWO_LINE_BREAK && rw.length === E.words.length) {
                                    var repLines = [];
                                    for (si = 0; si < segs.length; si++) {
                                        repLines.push(rw.slice(segs[si].start, segs[si].end).join(" "));
                                    }
                                    firstTf.contents = repLines.join("\r");
                                } else {
                                    firstTf.contents = styledRep;
                                }
                                repCounter.count++;
                                log.push(origParts.join(" + ") + " -> " + norm(firstTf.contents));
                            } else {
                                firstTf.contents = origParts.join(sep);
                                joinCounter.count++;
                                log.push(origParts.join(" + ") + " [joined " + segs.length + "-line]");
                            }

                            for (si = 1; si < segs.length; si++) {
                                if (CFG.REMOVE_MERGED_SECOND_FRAME) {
                                    try { segs[si].bx.tf.remove(); } catch (eRm) { segs[si].bx.tf.contents = ""; }
                                } else {
                                    segs[si].bx.tf.contents = "";
                                }
                            }
                        } catch (eJoin) {
                            for (si = 1; si < segs.length; si++) joinedHits.push(segs[si].bx.tf);
                        }
                    }
                } else {
                    for (si = 0; si < segs.length; si++) joinedHits.push(segs[si].bx.tf);
                }
            }
        }
        return splitCount;
    }

    // ======================= Room Names layer processing =======================
    var layerState = [];
    var repState = { count: 0 }, joinState = { count: 0 }, log = [];
    var totalScanned = 0, nRoomSplit = 0, centeredCount = 0;

    PROG.init(1);

    try {
        PROG.update(1, 1, roomsLayer.name, "Collecting text frames...", 0, 0, true);
        openLayerTree(roomsLayer, layerState);

        var frames = [];
        collectLayerTextFrames(roomsLayer, frames);
        totalScanned = frames.length;

        var joinedHits = [];
        var roomCand = {};

        for (var i = 0; i < totalScanned; i++) {
            if ((i & 63) === 0) {
                PROG.update(1, 1, roomsLayer.name, "Scanning " + (i + 1) + " / " + totalScanned + "...", totalScanned, 0, false);
            }
            var tf = frames[i];
            try {
                var s = tf.contents;
                if (!s || s.length > CFG.MAX_TEXT_LEN) continue;
                s = norm(s);
                if (s === "") continue;
                var u = s.toUpperCase();

                var hits = phraseMap[u];
                if (hits) {
                    var b = tf.geometricBounds;
                    var bx = { tf: tf, s: s, u: u, l: b[0], t: b[1], r: b[2], b: b[3], used: false };
                    for (var hi = 0; hi < hits.length; hi++) {
                        var h = hits[hi];
                        if (!roomCand[h.ei]) roomCand[h.ei] = {};
                        if (!roomCand[h.ei][h.start]) roomCand[h.ei][h.start] = [];
                        roomCand[h.ei][h.start].push({ bx: bx, start: h.start, end: h.end });
                    }
                }
            } catch (eFrame) {}
        }

        PROG.update(1, 1, roomsLayer.name, "Combining split labels...", totalScanned, 0, false);
        nRoomSplit = resolveMultilineChains(roomCand, lib, joinedHits, repState, joinState, CFG.PAIR_MAX_DIST_PT, log);

        if (CFG.CENTER_ALL_TEXT_AT_END) {
            PROG.update(1, 1, roomsLayer.name, "Centering text...", totalScanned, nRoomSplit, false);
            var centerTargets = CFG.CENTER_ONLY_JOINED_TEXT ? joinedHits : frames;
            centeredCount = centerTextFrames(centerTargets);
        }
    } finally {
        restoreLayerTree(layerState);
        PROG.close();
    }

    var T5 = new Date().getTime();
    var shortSummary = (CFG.DRY_RUN ? "[Dry Run] " : "") +
        'Layer "' + roomsLayer.name + '": scanned ' + totalScanned + " frame(s), combined " + nRoomSplit +
        " split label(s), centered " + centeredCount + " frame(s) in " + ((T5 - T0) / 1000).toFixed(2) + "s.";

    var msg = [shortSummary];
    if (libWarn) msg.push("WARNING: " + libWarn);
    msg.push("Room Names library entries: " + lib.length);
    if (log.length) msg.push(log.slice(0, 15).join("\n") + (log.length > 15 ? "\n..." : ""));

    var fullReport = msg.join("\n");
    $.writeln(fullReport);
    if (!CFG.SILENT && typeof alert === "function") alert(msg.join("\n\n"));

    var jsonParts = [];
    for (var li = 0; li < msg.length; li++) jsonParts.push('"' + jsonEscape(msg[li]) + '"');

    return '{"ok":true,"message":"' + jsonEscape(shortSummary) + '","summary":"' + jsonEscape(shortSummary) + '","log":[' + jsonParts.join(",") + ']}';
})();
