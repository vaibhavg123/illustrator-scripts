#target illustrator
// sh_text_step1.jsx
(function () {
    var STEP = "loading";

    function escapeJsonString(text) {
        if (typeof JSON !== "undefined" && typeof JSON.stringify === "function") {
            return JSON.stringify(String(text));
        }
        var e = String(text)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/[\r\n]+/g, " ");
        return '"' + e + '"';
    }

    function json(ok, text) {
        var q = escapeJsonString(text);
        return '{"ok":' + (ok ? "true" : "false") + ',"message":' + q + ',"error":' + (ok ? '""' : q) + ',"log":[' + q + ']}';
    }

    function fail(text) {
        if (typeof alert === "function") alert(text);
        return json(false, text);
    }

    function main() {
        if (!app.documents.length) return fail("Open a document first.");
        var doc = app.activeDocument, T0 = new Date().getTime();

        function nowMs() { return new Date().getTime(); }
        function secs() { return ((nowMs() - T0) / 1000).toFixed(1) + "s"; }

        function result(text) {
            var q = escapeJsonString(text);
            $.writeln(text);
            if (typeof alert === "function") alert(text);
            return '{"ok":true,"message":' + q + ',"log":[' + q + ']}';
        }

        var logFile = new File(Folder.desktop + "/vg_text_log.txt");
        logFile.open("w"); logFile.close();
        function mark(text) {
            logFile.open("a"); logFile.writeln(secs() + "  " + text); logFile.close();
        }

        var stageMs = {};
        function startStage() { return nowMs(); }
        function endStage(name, startTime, extra) {
            var elapsed = nowMs() - startTime;
            stageMs[name] = (stageMs[name] || 0) + elapsed;
            mark("[ms] " + name + ": " + elapsed + " ms" + (extra ? " (" + extra + ")" : ""));
            return elapsed;
        }

        var layerState = [];
        function unlockLayers(layers) {
            for (var i = 0; i < layers.length; i++) {
                var l = layers[i];
                if (l.locked || !l.visible) {
                    layerState.push([l, l.locked, l.visible]);
                    if (l.locked) l.locked = false;
                    if (!l.visible) l.visible = true;
                }
                if (l.layers && l.layers.length) unlockLayers(l.layers);
            }
        }

        function restoreLayers() {
            for (var i = layerState.length - 1; i >= 0; i--) {
                try {
                    layerState[i][0].visible = layerState[i][2];
                    layerState[i][0].locked = layerState[i][1];
                } catch (e) {}
            }
        }

        function readPayload() {
            var g = $.global, list = [g.VG_PAYLOAD, g.panelPayload, g.vgPayload, g.scriptPayload], i, p;
            for (i = 0; i < list.length; i++) {
                p = list[i];
                if (typeof p === "string") {
                    try {
                        if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
                            p = JSON.parse(p);
                        } else {
                            p = eval("(" + p + ")");
                        }
                    } catch (e) {
                        continue;
                    }
                }
                if (p && typeof p === "object") return p;
            }
            return null;
        }

        var tParse = startStage();
        var PAY = readPayload();
        if (!PAY || !PAY.libraries) return fail("No libraries received - run this from the panel.");

        var NAME = {
            small: "Small",
            rooms: "Room Names",
            rooms2: "Room Names 2",
            ceiling: "Ceiling Height",
            dimensions: "Dimensions"
        };
        for (var key in NAME) {
            if (PAY.standards && PAY.standards[key] && PAY.standards[key].layerName) {
                NAME[key] = PAY.standards[key].layerName;
            }
        }

        function norm(s) {
            return String(s)
                .replace(/[\u2018\u2019\u2032]/g, "'")
                .replace(/[\u201C\u201D\u2033]/g, '"')
                .replace(/[\r\n\u0003\u2028\u2029\t\u00A0]+/g, " ")
                .replace(/[ ]+/g, " ")
                .replace(/^[ ]+|[ ]+$/g, "");
        }

        function parseLib(text) {
            var lines = String(text || "").split(/\r\n|\r|\n/), o = { whole: {}, part: {} }, i, cut;
            for (i = 0; i < lines.length; i++) {
                var ln = norm(lines[i]);
                if (!ln || ln.charAt(0) === "#") continue;
                var eq = ln.indexOf("=");
                var find = norm(eq > -1 ? ln.substring(0, eq) : ln).toUpperCase();
                var rep = eq > -1 ? norm(ln.substring(eq + 1)) : "";
                if (!find) continue;
                var words = find.split(" "), entry = { rep: rep, id: i };
                o.whole["$" + find] = entry;
                for (cut = 1; cut < words.length; cut++) {
                    var a = "$" + words.slice(0, cut).join(" "), b = "$" + words.slice(cut).join(" ");
                    (o.part[a] = o.part[a] || []).push({ key: i + ":" + cut, e: entry, cut: cut, role: "A" });
                    (o.part[b] = o.part[b] || []).push({ key: i + ":" + cut, e: entry, cut: cut, role: "B" });
                }
            }
            return o;
        }

        var ORDER = ["small", "rooms", "rooms2", "ceiling"];
        var LIB = {};
        for (var o = 0; o < ORDER.length; o++) LIB[ORDER[o]] = parseLib(PAY.libraries[ORDER[o]]);
        endStage("parseLibraries", tParse);

        var CEIL = [
            /^\d+(\.\d+)?\s*'\s*(-?\s*\d+\s*"?)?\s*(CEILING|CLG)\.?$/i,
            /^\d+(\.\d+)?\s*FT\.?\s*(CEILING|CLG)\.?$/i
        ];
        var HEIGHT = /^\d+(\.\d+)?\s*'$/, WORD = /^(CEILING|CLG)\.?$/i;
        var DIMS = [
            /^\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?$/i,
            /^\d+\s*'\s*-\s*\d+(\s+\d+\/\d+)?\s*"?$/,
            /^\d+(\.\d+)?\s*(m|mm|cm)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*(m|mm|cm)$/i
        ];

        function any(list, s) {
            for (var i = 0; i < list.length; i++) if (list[i].test(s)) return true;
            return false;
        }

        function box(tf, s) {
            var b = tf.geometricBounds;
            return { tf: tf, s: s, l: b[0], t: b[1], r: b[2], b: b[3], used: false };
        }

        function pairUp(A, B) {   // nearest pairs within 120 pt, via a grid
            if (!A.length || !B.length) return [];
            var CELL = 120, grid = {}, cand = [], out = [], i, k, dx, dy;
            for (i = 0; i < A.length; i++) {
                var key = Math.floor((A[i].l + A[i].r) / 2 / CELL) + "," + Math.floor((A[i].t + A[i].b) / 2 / CELL);
                (grid[key] = grid[key] || []).push(A[i]);
            }
            for (i = 0; i < B.length; i++) {
                var lo = B[i], x = (lo.l + lo.r) / 2, y = (lo.t + lo.b) / 2;
                var lw = Math.max(lo.r - lo.l, 1), lh = Math.max(lo.t - lo.b, 1);
                for (dx = -1; dx <= 1; dx++) {
                    for (dy = -1; dy <= 1; dy++) {
                        var cell = grid[(Math.floor(x / CELL) + dx) + "," + (Math.floor(y / CELL) + dy)];
                        if (!cell) continue;
                        for (k = 0; k < cell.length; k++) {
                            var up = cell[k];
                            if (up === lo) continue;
                            var uw = Math.max(up.r - up.l, 1), uh = Math.max(up.t - up.b, 1);
                            var ax = Math.abs((up.l + up.r) / 2 - x), ay = Math.abs((up.t + up.b) / 2 - y);
                            var d = Math.sqrt(ax * ax + ay * ay), gap = up.b - lo.t;
                            if (d > 120) continue;
                            var stacked = gap >= -uh * 0.5 && gap <= uh * 2 && ax <= Math.max(uw, lw) * 1.5;
                            var side = ax <= Math.max(uw, lw) + Math.max(uh, lh) * 2.5 && ay <= Math.max(uh, lh) + Math.max(uw, lw) * 2.5 && ax + ay > 0;
                            if (stacked || side) cand.push({ u: up, l: lo, d: d });
                        }
                    }
                }
            }
            cand.sort(function (a, b) { return a.d - b.d; });
            for (i = 0; i < cand.length; i++) {
                if (cand[i].u.used || cand[i].l.used) continue;
                cand[i].u.used = cand[i].l.used = true;
                out.push([cand[i].u, cand[i].l]);
            }
            return out;
        }

        function classify(frames) {
            var singles = [], pairs = [], words = [], heights = [], buckets = {}, i, j, q;
            var tScan = startStage();
            for (i = 0; i < frames.length; i++) {
                if (i && i % 100 === 0) {
                    mark("  classifyScan progress: " + i + "/" + frames.length + " (" + (nowMs() - tScan) + " ms so far)");
                }
                try {
                    var tf = frames[i], raw = tf.contents;
                    if (!raw || raw.length > 80) continue;
                    var s = norm(raw);
                    if (!s) continue;
                    var u = "$" + s.toUpperCase(), target = null, hit = null;
                    for (j = 0; j < ORDER.length; j++) {
                        var ord = ORDER[j];
                        var wEntry = LIB[ord].whole[u];
                        if (wEntry && typeof wEntry === "object") {
                            target = ord;
                            hit = wEntry;
                            break;
                        }
                    }
                    if (!target && any(CEIL, s)) target = "ceiling";
                    if (target) {
                        singles.push({ tf: tf, target: target, raw: raw, s: s, rep: hit ? hit.rep : "" });
                        continue;
                    }
                    if (WORD.test(s)) { words.push(box(tf, s)); continue; }
                    if (HEIGHT.test(s)) { heights.push(box(tf, s)); continue; }
                    if (any(DIMS, s)) {
                        singles.push({ tf: tf, target: "dimensions", raw: raw, s: s, rep: "" });
                        continue;
                    }
                    var bx = null;
                    for (j = 0; j < ORDER.length; j++) {
                        var ordPart = ORDER[j];
                        var list = LIB[ordPart].part[u];
                        if (!list || !list.length) continue;
                        bx = bx || box(tf, s);
                        for (q = 0; q < list.length; q++) {
                            var p = list[q], k = ordPart + ":" + p.key;
                            var bk = buckets[k] || (buckets[k] = { target: ordPart, e: p.e, cut: p.cut, A: [], B: [] });
                            bk[p.role].push(bx);
                        }
                    }
                } catch (err) {}
            }
            endStage("classifyScan", tScan, "frames=" + frames.length + ", words=" + words.length + ", heights=" + heights.length);

            var tPair = startStage();
            var hp = pairUp(heights, words);
            for (i = 0; i < hp.length; i++) pairs.push({ a: hp[i][0], b: hp[i][1], target: "ceiling", e: null });
            for (i = 0; i < words.length; i++) {
                if (!words[i].used) {
                    singles.push({ tf: words[i].tf, target: "ceiling", raw: words[i].s, s: words[i].s, rep: "" });
                }
            }
            var bucketCount = 0;
            for (var key2 in buckets) {
                if (!buckets.hasOwnProperty(key2)) continue;
                bucketCount++;
                var B = buckets[key2], A = [], C = [];
                for (i = 0; i < B.A.length; i++) if (!B.A[i].used) A.push(B.A[i]);
                for (i = 0; i < B.B.length; i++) if (!B.B[i].used) C.push(B.B[i]);
                var rp = pairUp(A, C);
                for (i = 0; i < rp.length; i++) pairs.push({ a: rp[i][0], b: rp[i][1], target: B.target, e: B.e, cut: B.cut });
            }
            endStage("pairUp", tPair, "ceilPairs=" + hp.length + ", partBuckets=" + bucketCount + ", totalPairs=" + pairs.length);
            return { singles: singles, pairs: pairs };
        }

        var skip = {};
        skip[NAME.small] = skip[NAME.rooms] = skip[NAME.ceiling] = true;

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

        var clipById = {}, clipList = [];
        function cropped(tf) {
            var p = tf.parent, b = null;
            while (p && p.typename === "GroupItem") {
                var key = p.uuid ? "g" + p.uuid : null, info = key ? clipById[key] : null;
                for (var k = 0; !key && !info && k < clipList.length; k++) if (clipList[k].g === p) info = clipList[k];
                if (!info) {
                    info = { g: p, on: p.clipped, bd: null };
                    if (info.on) {
                        for (var j = 0; j < p.pathItems.length && !info.bd; j++) {
                            if (p.pathItems[j].clipping) info.bd = p.pathItems[j].geometricBounds;
                        }
                        for (j = 0; j < p.compoundPathItems.length && !info.bd; j++) {
                            var c = p.compoundPathItems[j];
                            if (c.pathItems.length && c.pathItems[0].clipping) info.bd = c.geometricBounds;
                        }
                    }
                    if (key) clipById[key] = info; else clipList.push(info);
                }
                if (info.on) {
                    var cb = info.bd;
                    if (!cb) return true;
                    b = b || tf.geometricBounds;
                    if (b[0] < cb[0] - 0.5 || b[2] > cb[2] + 0.5 || b[1] > cb[1] + 0.5 || b[3] < cb[3] - 0.5) return true;
                }
                p = p.parent;
            }
            return false;
        }

        var stats = { single: 0, failed: 0, cropped: 0 };
        function moveOne(tf, layer) {
            var unlockedGroups = [];
            try {
                var p = tf.parent;
                while (p && p.typename === "GroupItem") {
                    if (p.locked) {
                        unlockedGroups.push(p);
                        p.locked = false;
                    }
                    p = p.parent;
                }
                var lk = tf.locked;
                if (lk) tf.locked = false;
                tf.move(layer, ElementPlacement.PLACEATEND);
                if (lk) tf.locked = true;
                stats.single++;
            } catch (e) {
                stats.failed++;
            } finally {
                for (var g = unlockedGroups.length - 1; g >= 0; g--) {
                    try { unlockedGroups[g].locked = true; } catch (ignore) {}
                }
            }
        }

        function add(moves, target, tf) {
            if (!target || !tf) return;
            (moves[target] = moves[target] || []).push(tf);
        }

        STEP = "starting";
        var oldActive = doc.activeLayer;
        try {
            STEP = "unlocking layers";
            var tUnlock = startStage();
            unlockLayers(doc.layers);
            endStage("unlockLayers", tUnlock);

            STEP = "reading text"; mark("reading text");
            var tRead = startStage();
            var c = doc.textFrames, frames = [], i;
            for (i = 0; i < c.length; i++) {
                try {
                    if (!skip[c[i].layer.name]) frames.push(c[i]);
                } catch (ignore) {}
            }
            endStage("readAndFilterFrames", tRead, "total=" + c.length + ", active=" + frames.length);

            STEP = "matching " + frames.length + " texts";
            mark("matching " + frames.length + " texts");
            var tMatch = startStage();
            var found = classify(frames), moves = {};
            for (i = 0; i < found.singles.length; i++) add(moves, found.singles[i].target, found.singles[i].tf);
            for (i = 0; i < found.pairs.length; i++) {
                add(moves, found.pairs[i].target, found.pairs[i].a.tf);
                add(moves, found.pairs[i].target, found.pairs[i].b.tf);
            }
            endStage("classifyTotal", tMatch, "singles=" + found.singles.length + ", pairs=" + found.pairs.length);

            var matchedAt = secs(), report = "";

            for (var target in moves) {
                if (!moves.hasOwnProperty(target)) continue;
                STEP = "moving to " + (NAME[target] || target);
                var name = NAME[target] || target;
                var tMoveStage = startStage();
                var layer = findLayer(doc.layers, name);
                if (!layer) { layer = doc.layers.add(); layer.name = name; }
                var list = moves[target];
                mark("moving " + list.length + " to " + name);
                for (i = 0; i < list.length; i++) {
                    if (i && i % 100 === 0) mark("  moved " + i);
                    var tf = list[i];
                    if (tf.parent === layer) continue;
                    if (cropped(tf)) { stats.cropped++; continue; }
                    moveOne(tf, layer);
                }
                endStage("moveTo:" + name, tMoveStage, "count=" + list.length);
                report += " | " + name + ": " + list.length;
            }
        } finally {
            var tRestore = startStage();
            try { doc.activeLayer = oldActive; } catch (e) {}
            restoreLayers();
            endStage("restoreLayers", tRestore);
        }

        var summaryParts = [], sKey;
        for (sKey in stageMs) {
            if (stageMs.hasOwnProperty(sKey)) summaryParts.push(sKey + "=" + stageMs[sKey] + "ms");
        }
        var msSummary = summaryParts.join(", ");
        mark("done | " + msSummary);
        return result(
            "Sorted" + report +
            " | moved " + stats.single +
            ", failed " + stats.failed +
            ", cropped " + stats.cropped +
            " | matching " + matchedAt +
            ", total " + secs() +
            " | " + msSummary
        );
    }

    try {
        return main();
    } catch (err) {
        return fail("Script error at step '" + STEP + "', line " + err.line + ": " + err.message);
    }
})();
