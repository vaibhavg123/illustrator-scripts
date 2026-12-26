#target illustrator
// sh_combine_and_center.jsx - combines 2, 3, 4+ line split text frames
// (ceiling pairs & panel library split labels) and center-aligns text without moving position.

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
        DO_CEILING: true,
        DO_ROOMS: true,
        DO_ROOMS2: true,
        DO_SMALL: true,
        DRY_RUN: false,                 // true = only count, change nothing
        SILENT: !!hasPanelBridge,       // true = no final alert when run from panel
        SHOW_PROGRESS: true,            // true = show live ScriptUI progress palette
        KEEP_CASE: true,                // follows the case style of the original
        MAX_TEXT_LEN: 80,               // longer texts are skipped before matching
        PAIR_MAX_GAP_FACTOR: 2.0,       // split labels: max gap = factor x frame size
        PAIR_MAX_DIST_PT: 120,          // max center-to-center distance (pt) between consecutive split frames
        CEILING_PAIR_MAX_DIST_PT: 120,  // same, for ceiling height + CEILING pairs
        ALLOW_VERTICAL_PAIR: true,      // also pair rotated/vertical or side-by-side split label frames
        JOIN_CEILING_PAIRS: true,       // true = join nearby height + CEILING into one frame on ONE line
        REMOVE_MERGED_CEILING_SECOND_FRAME: true, // true = remove second frame after joining
        REPLACE_CLG: true,              // true = rename CLG / CLG. to CEILING in joined ceiling labels
        JOIN_SPLIT_PAIRS: true,         // true = join nearby split room/small chains into first frame
        KEEP_MULTILINE_BREAK: true,     // true = join split frames with "\r" to keep multiline layout
        REMOVE_MERGED_EXTRA_FRAMES: true, // true = remove extra frames after joining (false = clear text)
        CENTER_ALL_TEXT_AT_END: true,   // true = center-justify text frames without moving position
        CENTER_ONLY_JOINED_TEXT: false, // false = all processed text frames; true = only frames joined in this run

        CEILING_HEIGHT: /^\d+(\.\d+)?\s*'$/,
        CEILING_WORD: /^(CEILING|CLG)\.?$/i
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

                lblLayer = win.add("statictext", undefined, "Preparing layers...");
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

    function fixCeilingAbbr(str) {
        return String(str).replace(/\bCLG\b\.?/gi, function (m) {
            var letters = m.replace(/[^A-Za-z]/g, "");
            if (letters === letters.toUpperCase()) return "CEILING";
            if (letters === letters.toLowerCase()) return "ceiling";
            return "Ceiling";
        });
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
        // Sort longest multi-word entries first so 3-4 line labels match before 2-line sub-phrases
        out.sort(function (a, b) { return b.words.length - a.words.length; });
        return out;
    }

    // Index every contiguous sub-phrase (1 to W-1 words) for N-line matching
    function buildPhraseMap(entries) {
        var pMap = {};
        for (var idx = 0; idx < entries.length; idx++) {
            var words = entries[idx].words;
            var wc = words.length;
            if (wc < 2) continue;
            for (var s = 0; s < wc; s++) {
                for (var e = s + 1; e <= wc; e++) {
                    if (s === 0 && e === wc) continue; // skip whole-entry match
                    var phrase = words.slice(s, e).join(" ");
                    (pMap[phrase] = pMap[phrase] || []).push({ ei: idx, start: s, end: e });
                }
            }
        }
        return pMap;
    }

    var PAYLOAD = readPayload();
    var LIBS = (PAYLOAD && PAYLOAD.libraries) ? PAYLOAD.libraries : null;
    var libWarn = LIBS ? "" : "No libraries received from the panel - only ceiling height + CEILING pairs will be combined.";

    var lib = CFG.DO_ROOMS && LIBS ? parseLib(libLines(LIBS.rooms)) : [];
    var phraseMap = buildPhraseMap(lib);

    var lib2 = CFG.DO_ROOMS2 && LIBS ? parseLib(libLines(LIBS.rooms2)) : [];
    var phraseMap2 = buildPhraseMap(lib2);

    var smallLib = CFG.DO_SMALL && LIBS ? parseLib(libLines(LIBS.small)) : [];
    var smallPhraseMap = buildPhraseMap(smallLib);

    var ceilLib = CFG.DO_CEILING && LIBS ? parseLib(libLines(LIBS.ceiling)) : [];
    var ceilPhraseMap = buildPhraseMap(ceilLib);

    // ======================= spatial proximity & N-line chaining =======================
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

    function pairUp(A, B, maxDistPt) {
        var out = [], i, k, c, cand = [];
        if (!A.length || !B.length) return out;
        for (i = 0; i < B.length; i++) {
            for (k = 0; k < A.length; k++) {
                var d = pairDistanceIfNear(A[k], B[i], maxDistPt);
                if (d >= 0) cand.push({ u: A[k], l: B[i], d: d });
            }
        }
        cand.sort(function (a, b) { return a.d - b.d; });
        for (i = 0; i < cand.length; i++) {
            c = cand[i];
            if (c.u.used || c.l.used) continue;
            c.u.used = true;
            c.l.used = true;
            out.push([c.u, c.l]);
        }
        return out;
    }

    // Shared box cache per frame so `used` flag is respected across all libraries
    var frameBoxMap = {};
    function getBox(idx, tf, s, u) {
        var bx = frameBoxMap[idx];
        if (!bx) {
            var b = tf.geometricBounds;
            bx = { idx: idx, tf: tf, s: s, u: u, l: b[0], t: b[1], r: b[2], b: b[3], used: false };
            frameBoxMap[idx] = bx;
        }
        return bx;
    }

    function addCandidate(entryMap, hitList, bx) {
        if (!hitList) return;
        for (var i = 0; i < hitList.length; i++) {
            var h = hitList[i];
            if (!entryMap[h.ei]) entryMap[h.ei] = {};
            if (!entryMap[h.ei][h.start]) entryMap[h.ei][h.start] = [];
            entryMap[h.ei][h.start].push({ bx: bx, start: h.start, end: h.end });
        }
    }

    function resolveMultilineChains(entryMap, entries, joinedHits, repCounter, joinCounter, tagSuffix, maxDistPt) {
        var splitCount = 0;
        // Iterate entries in index order (already sorted longest-first)
        for (var ei = 0; ei < entries.length; ei++) {
            var byStart = entryMap[ei];
            if (!byStart || !byStart[0]) continue;
            var E = entries[ei];
            var targetLen = E.words.length;
            var allChains = [];

            function dfs(pos, chain, totalDist) {
                if (pos === targetLen) {
                    if (chain.length >= 2) {
                        allChains.push({ segs: chain.slice(0), dist: totalDist });
                    }
                    return;
                }
                var opts = byStart[pos];
                if (!opts) return;
                for (var oi = 0; oi < opts.length; oi++) {
                    var seg = opts[oi];
                    if (seg.bx.used) continue;
                    // Avoid reusing the same frame inside one chain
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
                    dfs(seg.end, chain, totalDist + stepDist);
                    chain.pop();
                }
            }

            dfs(0, [], 0);
            if (!allChains.length) continue;

            // Prefer closest chains
            allChains.sort(function (a, b) { return a.dist - b.dist; });

            for (var chIdx = 0; chIdx < allChains.length; chIdx++) {
                var segs = allChains[chIdx].segs;
                var conflict = false;
                var si;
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
                            var sep = CFG.KEEP_MULTILINE_BREAK ? "\r" : " ";
                            var origParts = [];
                            for (si = 0; si < segs.length; si++) origParts.push(segs[si].bx.s);
                            var origFull = origParts.join(" ");

                            if (E.rep) {
                                var styledRep = styled(origFull, E.rep);
                                var rw = styledRep.split(/\s+/);
                                if (CFG.KEEP_MULTILINE_BREAK && rw.length === E.words.length) {
                                    var repLines = [];
                                    for (si = 0; si < segs.length; si++) {
                                        repLines.push(rw.slice(segs[si].start, segs[si].end).join(" "));
                                    }
                                    firstTf.contents = repLines.join("\r");
                                } else {
                                    firstTf.contents = styledRep;
                                }
                                repCounter.count++;
                                log.push(origParts.join(" + ") + " -> " + norm(firstTf.contents) + (tagSuffix || ""));
                            } else {
                                firstTf.contents = origParts.join(sep);
                                joinCounter.count++;
                                log.push(origParts.join(" + ") + " [joined " + segs.length + "-line]" + (tagSuffix || ""));
                            }

                            for (si = 1; si < segs.length; si++) {
                                if (CFG.REMOVE_MERGED_EXTRA_FRAMES) {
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

    // ======================= layer-by-layer processing =======================
    var totalLayers = doc.layers.length;
    var repState = { count: 0 }, joinState = { count: 0 }, log = [];
    var totalScanned = 0, centeredCount = 0;
    var nCeilPairs = 0, nCeilSplit = 0, nRoomSplit = 0, nRoom2Split = 0, nSmallSplit = 0;

    PROG.init(totalLayers);

    try {
        for (var lIdx = 0; lIdx < totalLayers; lIdx++) {
            var curLayer = doc.layers[lIdx];
            var curLayerName = curLayer.name;
            var layerState = [];

            PROG.update(lIdx + 1, totalLayers, curLayerName, "Collecting text frames...", totalScanned, joinState.count + repState.count, true);

            openLayerTree(curLayer, layerState);

            var frames = [];
            collectLayerTextFrames(curLayer, frames);
            var n = frames.length;
            totalScanned += n;

            if (n === 0) {
                restoreLayerTree(layerState);
                continue;
            }

            frameBoxMap = {};
            var joinedHits = [];
            var words = [], heights = [];
            var roomCand = {}, room2Cand = {}, smallCand = {}, ceilCand = {};

            for (var i = 0; i < n; i++) {
                if ((i & 63) === 0) {
                    PROG.update(lIdx + 1, totalLayers, curLayerName, "Scanning " + (i + 1) + " / " + n + "...", totalScanned, joinState.count + repState.count, false);
                }
                var tf = frames[i];
                try {
                    var s = tf.contents;
                    if (!s || s.length > CFG.MAX_TEXT_LEN) continue;
                    s = norm(s);
                    if (s === "") continue;
                    var u = s.toUpperCase();

                    if (CFG.DO_CEILING) {
                        if (CFG.CEILING_WORD.test(s)) { words.push(getBox(i, tf, s, u)); continue; }
                        if (CFG.CEILING_HEIGHT.test(s)) { heights.push(getBox(i, tf, s, u)); continue; }
                    }

                    var sh = CFG.DO_SMALL ? smallPhraseMap[u] : null;
                    var r2h = CFG.DO_ROOMS2 ? phraseMap2[u] : null;
                    var rh = CFG.DO_ROOMS ? phraseMap[u] : null;
                    var ch = CFG.DO_CEILING ? ceilPhraseMap[u] : null;

                    if (sh || r2h || rh || ch) {
                        var bx = getBox(i, tf, s, u);
                        if (sh) addCandidate(smallCand, sh, bx);
                        if (r2h) addCandidate(room2Cand, r2h, bx);
                        if (rh) addCandidate(roomCand, rh, bx);
                        if (ch) addCandidate(ceilCand, ch, bx);
                    }
                } catch (eFrame) {}
            }

            // ---- ceiling pairs (within this layer)
            PROG.update(lIdx + 1, totalLayers, curLayerName, "Combining split labels...", totalScanned, joinState.count + repState.count, false);
            if (words.length && heights.length) {
                var cp = pairUp(heights, words, CFG.CEILING_PAIR_MAX_DIST_PT);
                for (var k2 = 0; k2 < cp.length; k2++) {
                    var hBox = cp[k2][0], wBox = cp[k2][1];
                    if (hBox.tf === wBox.tf) continue;
                    joinedHits.push(hBox.tf);
                    nCeilPairs++;
                    if (CFG.JOIN_CEILING_PAIRS && !CFG.DRY_RUN) {
                        try {
                            var joinedCeil = norm(hBox.s + " " + wBox.s);
                            if (CFG.REPLACE_CLG) {
                                var fixedCeil = fixCeilingAbbr(joinedCeil);
                                if (fixedCeil !== joinedCeil) { joinedCeil = fixedCeil; repState.count++; }
                            }
                            hBox.tf.contents = joinedCeil;
                            joinState.count++;
                            log.push(hBox.s + " + " + wBox.s + " -> " + joinedCeil + " [1-line Ceiling]");
                            if (CFG.REMOVE_MERGED_CEILING_SECOND_FRAME) {
                                try { wBox.tf.remove(); } catch (eCeilRm) { wBox.tf.contents = ""; }
                            } else {
                                wBox.tf.contents = "";
                            }
                        } catch (eCeilJoin) {
                            joinedHits.push(wBox.tf);
                        }
                    }
                }
            }

            // ---- library N-line split chains (2, 3, 4+ lines)
            nSmallSplit += resolveMultilineChains(smallCand, smallLib, joinedHits, repState, joinState, " [Small]", CFG.PAIR_MAX_DIST_PT);
            nRoomSplit += resolveMultilineChains(roomCand, lib, joinedHits, repState, joinState, "", CFG.PAIR_MAX_DIST_PT);
            nRoom2Split += resolveMultilineChains(room2Cand, lib2, joinedHits, repState, joinState, " [Room Names 2]", CFG.PAIR_MAX_DIST_PT);
            nCeilSplit += resolveMultilineChains(ceilCand, ceilLib, joinedHits, repState, joinState, " [Ceiling]", CFG.PAIR_MAX_DIST_PT);

            // ---- center text frames while layer is already unlocked
            if (CFG.CENTER_ALL_TEXT_AT_END) {
                PROG.update(lIdx + 1, totalLayers, curLayerName, "Centering text...", totalScanned, joinState.count + repState.count, false);
                var centerTargets = CFG.CENTER_ONLY_JOINED_TEXT ? joinedHits : frames;
                centeredCount += centerTextFrames(centerTargets);
            }

            restoreLayerTree(layerState);
        }
    } finally {
        PROG.close();
    }

    var T5 = new Date().getTime();
    var totalCombined = nCeilPairs + nCeilSplit + nRoomSplit + nRoom2Split + nSmallSplit;
    var shortSummary = (CFG.DRY_RUN ? "[Dry Run] " : "") +
        "Scanned " + totalScanned + " frames across " + totalLayers + " layers, combined " + totalCombined +
        " split label(s), centered " + centeredCount + " frame(s) in " + ((T5 - T0) / 1000).toFixed(2) + "s.";

    var msg = [shortSummary];
    if (libWarn) msg.push("WARNING: " + libWarn);
    msg.push("Combined: " + nCeilPairs + " ceiling pair(s), " + nRoomSplit + " room split(s), " + nRoom2Split + " room2 split(s), " + nSmallSplit + " small split(s), " + nCeilSplit + " ceiling-lib split(s).");
    if (log.length) msg.push(log.slice(0, 15).join("\n") + (log.length > 15 ? "\n..." : ""));

    var fullReport = msg.join("\n");
    $.writeln(fullReport);
    if (!CFG.SILENT && typeof alert === "function") alert(msg.join("\n\n"));

    var jsonParts = [];
    for (var li = 0; li < msg.length; li++) jsonParts.push('"' + jsonEscape(msg[li]) + '"');

    return '{"ok":true,"message":"' + jsonEscape(shortSummary) + '","summary":"' + jsonEscape(shortSummary) + '","log":[' + jsonParts.join(",") + ']}';
})();
