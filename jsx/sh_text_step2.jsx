#target illustrator
// sh_text_step2.jsx - combines split text frames (ceiling pairs & 2/3/4+ line panel library split labels)
// and center-aligns text frames without shifting their position.

(function () {
    if (app.documents.length === 0) {
        var noDocMsg = "Open a document first.";
        if (typeof alert === "function") alert(noDocMsg);
        return JSON.stringify({ ok: false, error: noDocMsg, message: noDocMsg, log: [noDocMsg] });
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
        KEEP_CASE: true,                // BED 4 -> BEDROOM 4 (follows the case style of the original)
        MAX_TEXT_LEN: 80,               // longer texts are skipped before matching
        PAIR_MAX_GAP_FACTOR: 2.0,       // split labels: max gap = factor x frame size
        PAIR_MAX_DIST_PT: 120,          // max center-to-center distance (pt) for split room/small pairs (0/null = no cap)
        CEILING_PAIR_MAX_DIST_PT: 120,  // same, for ceiling height + CEILING pairs (0/null = no cap)
        ALLOW_VERTICAL_PAIR: true,      // also pair rotated/vertical or side-by-side split label frames
        JOIN_CEILING_PAIRS: true,       // true = join nearby height + CEILING into one frame on ONE line
        REMOVE_MERGED_CEILING_SECOND_FRAME: true, // true = remove second frame after joining (false = clear text)
        REPLACE_CLG: true,              // true = rename CLG / CLG. to CEILING in joined ceiling labels
        JOIN_SPLIT_PAIRS: true,         // true = join nearby split room/small frames into first frame
        KEEP_TWO_LINE_BREAK: true,      // true = join split frames with line breaks "\r" to keep multi-line layout
        REMOVE_MERGED_SECOND_FRAME: true, // true = remove merged trailing frames after joining (false = clear text)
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

    function joinParts(parts) {
        var sep = CFG.KEEP_TWO_LINE_BREAK ? "\r" : " ";
        return parts.join(sep);
    }

    // Index all proper contiguous sub-phrases so 2-, 3-, 4+-line splits all match
    function buildSubPartMap(entries) {
        var pMap = {};
        for (var idx = 0; idx < entries.length; idx++) {
            var words = entries[idx].words;
            var wc = words.length;
            if (wc < 2) continue;
            for (var start = 0; start < wc; start++) {
                for (var end = start + 1; end <= wc; end++) {
                    if (start === 0 && end === wc) continue; // skip full unsplit phrase
                    var sub = words.slice(start, end).join(" ");
                    (pMap[sub] = pMap[sub] || []).push({ ei: idx, start: start, end: end });
                }
            }
        }
        return pMap;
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
            var w = f.toUpperCase().split(" ");
            out.push({ find: f.toUpperCase(), words: w, wc: w.length, rep: rep });
        }
        return out;
    }

    var PAYLOAD = readPayload();
    var LIBS = (PAYLOAD && PAYLOAD.libraries) ? PAYLOAD.libraries : null;
    var libWarn = LIBS ? "" : "No libraries received from the panel - only ceiling height + CEILING pairs will be combined.";

    var lib = CFG.DO_ROOMS && LIBS ? parseLib(libLines(LIBS.rooms)) : [];
    var partMap = buildSubPartMap(lib);

    var lib2 = CFG.DO_ROOMS2 && LIBS ? parseLib(libLines(LIBS.rooms2)) : [];
    var partMap2 = buildSubPartMap(lib2);

    var smallLib = CFG.DO_SMALL && LIBS ? parseLib(libLines(LIBS.small)) : [];
    var smallPartMap = buildSubPartMap(smallLib);

    var ceilLib = CFG.DO_CEILING && LIBS ? parseLib(libLines(LIBS.ceiling)) : [];
    var ceilPartMap = buildSubPartMap(ceilLib);

    // ======================= spatial proximity & pairing =======================
    function pairDistance(up, lo, maxDistPt) {
        if (!up || !lo || up.tf === lo.tf) return -1;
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

        if (!stackedOk && !vertOk) return -1;
        return dist;
    }

    function pairUp(A, B, maxDistPt) {
        var out = [], i, k, c;
        if (!A.length || !B.length) return out;
        var hasCap = (typeof maxDistPt === "number" && maxDistPt > 0);
        var maxW = 1, maxH = 1;
        for (i = 0; i < A.length; i++) { maxW = Math.max(maxW, A[i].r - A[i].l); maxH = Math.max(maxH, A[i].t - A[i].b); }
        for (i = 0; i < B.length; i++) { maxW = Math.max(maxW, B[i].r - B[i].l); maxH = Math.max(maxH, B[i].t - B[i].b); }
        var maxSpan = Math.max(maxW, maxH, 10);
        var CELL = Math.max(maxSpan * (CFG.PAIR_MAX_GAP_FACTOR + 2), 25);
        if (hasCap) CELL = Math.min(CELL, Math.max(maxDistPt, 10));
        var grid = {}, key;
        for (i = 0; i < A.length; i++) {
            key = Math.floor((A[i].l + A[i].r) / 2 / CELL) + "," + Math.floor((A[i].t + A[i].b) / 2 / CELL);
            (grid[key] = grid[key] || []).push(A[i]);
        }
        var cand = [];
        for (i = 0; i < B.length; i++) {
            var lo = B[i], lcx = (lo.l + lo.r) / 2, lcy = (lo.t + lo.b) / 2;
            var cx = Math.floor(lcx / CELL), cy = Math.floor(lcy / CELL), dx, dy;
            for (dx = -1; dx <= 1; dx++) for (dy = -1; dy <= 1; dy++) {
                var lst = grid[(cx + dx) + "," + (cy + dy)];
                if (!lst) continue;
                for (k = 0; k < lst.length; k++) {
                    var up = lst[k];
                    var dist = pairDistance(up, lo, maxDistPt);
                    if (dist < 0) continue;
                    cand.push({ u: up, l: lo, d: dist });
                }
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

    function makeBox(tf, s, u) {
        var b = tf.geometricBounds;
        return { tf: tf, s: s, u: u, l: b[0], t: b[1], r: b[2], b: b[3], used: false };
    }

    function addBucketHit(buckets, spe, box) {
        var b = buckets[spe.ei];
        if (!b) b = buckets[spe.ei] = { ei: spe.ei, byStart: {} };
        var arr = b.byStart[spe.start];
        if (!arr) arr = b.byStart[spe.start] = [];
        arr.push({ box: box, start: spe.start, end: spe.end });
    }

    function resolveSplitBuckets(buckets, entries, joinedHits, repCounter, joinCounter, tagSuffix, maxDistPt) {
        var splitCount = 0, bkey;
        var entryList = [];
        for (bkey in buckets) {
            if (buckets[bkey].byStart[0] && buckets[bkey].byStart[0].length) {
                entryList.push(buckets[bkey]);
            }
        }

        // Process longer phrases first (e.g. 3-4 word labels before 2-word sub-labels)
        entryList.sort(function (a, b) {
            return entries[b.ei].wc - entries[a.ei].wc;
        });

        for (var eIdx = 0; eIdx < entryList.length; eIdx++) {
            var B = entryList[eIdx];
            var E = entries[B.ei];
            var starts = B.byStart[0];
            if (!starts || !starts.length) continue;

            var foundChains = [];

            function dfs(currNode, chain, totalDist) {
                if (currNode.end === E.wc) {
                    if (chain.length >= 2) {
                        foundChains.push({
                            chain: chain.slice(0),
                            totalDist: totalDist,
                            avgDist: totalDist / (chain.length - 1)
                        });
                    }
                    return;
                }
                var nextList = B.byStart[currNode.end];
                if (!nextList || !nextList.length) return;
                for (var ni = 0; ni < nextList.length; ni++) {
                    var nxt = nextList[ni];
                    if (nxt.box.used) continue;
                    var dup = false;
                    for (var ci = 0; ci < chain.length; ci++) {
                        if (chain[ci].box.tf === nxt.box.tf) { dup = true; break; }
                    }
                    if (dup) continue;
                    var d = pairDistance(currNode.box, nxt.box, maxDistPt);
                    if (d < 0) continue;
                    chain.push(nxt);
                    dfs(nxt, chain, totalDist + d);
                    chain.pop();
                }
            }

            for (var si = 0; si < starts.length; si++) {
                if (starts[si].box.used) continue;
                dfs(starts[si], [starts[si]], 0);
            }

            if (!foundChains.length) continue;

            foundChains.sort(function (a, b) {
                if (a.avgDist !== b.avgDist) return a.avgDist - b.avgDist;
                return a.totalDist - b.totalDist;
            });

            for (var fi = 0; fi < foundChains.length; fi++) {
                var ch = foundChains[fi].chain;
                var anyUsed = false, k;
                for (k = 0; k < ch.length; k++) {
                    if (ch[k].box.used) { anyUsed = true; break; }
                }
                if (anyUsed) continue;

                for (k = 0; k < ch.length; k++) ch[k].box.used = true;
                splitCount++;

                var firstBox = ch[0].box;
                var origParts = [];
                for (k = 0; k < ch.length; k++) origParts.push(ch[k].box.s);

                if (CFG.JOIN_SPLIT_PAIRS) {
                    joinedHits.push(firstBox.tf);
                    if (!CFG.DRY_RUN) {
                        try {
                            if (E.rep) {
                                var styledRep = styled(origParts.join(" "), E.rep);
                                var rw = styledRep.split(/\s+/);
                                if (CFG.KEEP_TWO_LINE_BREAK && rw.length >= ch.length) {
                                    var repLines = [], pos = 0;
                                    for (k = 0; k < ch.length; k++) {
                                        var span = ch[k].end - ch[k].start;
                                        if (k === ch.length - 1) {
                                            repLines.push(rw.slice(pos).join(" "));
                                        } else {
                                            repLines.push(rw.slice(pos, pos + span).join(" "));
                                            pos += span;
                                        }
                                    }
                                    firstBox.tf.contents = joinParts(repLines);
                                } else {
                                    firstBox.tf.contents = styledRep;
                                }
                                repCounter.count++;
                                log.push(origParts.join(" + ") + " -> " + norm(firstBox.tf.contents) + (tagSuffix || ""));
                            } else {
                                firstBox.tf.contents = joinParts(origParts);
                                joinCounter.count++;
                                log.push(origParts.join(" + ") + " [joined " + ch.length + "-line]" + (tagSuffix || ""));
                            }

                            for (k = 1; k < ch.length; k++) {
                                if (CFG.REMOVE_MERGED_SECOND_FRAME) {
                                    try { ch[k].box.tf.remove(); } catch (eRm) { ch[k].box.tf.contents = ""; }
                                } else {
                                    ch[k].box.tf.contents = "";
                                }
                            }
                        } catch (eJoin) {
                            for (k = 1; k < ch.length; k++) joinedHits.push(ch[k].box.tf);
                        }
                    }
                } else {
                    for (k = 0; k < ch.length; k++) joinedHits.push(ch[k].box.tf);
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

            var joinedHits = [];
            var words = [], heights = [], buckets = {}, buckets2 = {}, smallBuckets = {}, ceilBuckets = {};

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
                        if (CFG.CEILING_WORD.test(s)) { words.push(makeBox(tf, s, u)); continue; }
                        if (CFG.CEILING_HEIGHT.test(s)) { heights.push(makeBox(tf, s, u)); continue; }
                    }

                    var spl = CFG.DO_SMALL ? smallPartMap[u] : null;
                    var pl2 = CFG.DO_ROOMS2 ? partMap2[u] : null;
                    var pl  = CFG.DO_ROOMS ? partMap[u] : null;
                    var cpl = CFG.DO_CEILING ? ceilPartMap[u] : null;

                    if (!spl && !pl2 && !pl && !cpl) continue;

                    var sharedBox = makeBox(tf, s, u);
                    var q;
                    if (spl) {
                        for (q = 0; q < spl.length; q++) addBucketHit(smallBuckets, spl[q], sharedBox);
                    }
                    if (pl2) {
                        for (q = 0; q < pl2.length; q++) addBucketHit(buckets2, pl2[q], sharedBox);
                    }
                    if (pl) {
                        for (q = 0; q < pl.length; q++) addBucketHit(buckets, pl[q], sharedBox);
                    }
                    if (cpl) {
                        for (q = 0; q < cpl.length; q++) addBucketHit(ceilBuckets, cpl[q], sharedBox);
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

            // ---- library split chains (2, 3, 4+ lines)
            nSmallSplit += resolveSplitBuckets(smallBuckets, smallLib, joinedHits, repState, joinState, " [Small]", CFG.PAIR_MAX_DIST_PT);
            nRoomSplit  += resolveSplitBuckets(buckets, lib, joinedHits, repState, joinState, "", CFG.PAIR_MAX_DIST_PT);
            nRoom2Split += resolveSplitBuckets(buckets2, lib2, joinedHits, repState, joinState, " [Room Names 2]", CFG.PAIR_MAX_DIST_PT);
            nCeilSplit  += resolveSplitBuckets(ceilBuckets, ceilLib, joinedHits, repState, joinState, " [Ceiling]", CFG.PAIR_MAX_DIST_PT);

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
