#target illustrator
// sh_text_step2.jsx - Combine split texts (horizontal & vertical) into multiline, rename, and center.
(function () {
    var STEP = "loading";
    function json(ok, text) {
        var e = String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ");
        return '{"ok":' + ok + ',"message":"' + e + '","error":"' + (ok ? "" : e) + '","log":["' + e + '"]}';
    }
    function fail(text) {
        if (typeof alert === "function") alert(text);
        return json(false, text);
    }

    function main() {
        if (!app.documents.length) return fail("Open a document first.");
        var doc = app.activeDocument, T0 = new Date().getTime();

        var CFG = {
            MAX_TEXT_LEN: 80,
            PAIR_MAX_GAP_FACTOR: 2.0,
            PAIR_MAX_DIST_PT: 120,
            CEILING_PAIR_MAX_DIST_PT: 120,
            ALLOW_VERTICAL_PAIR: true,
            KEEP_CASE: true,
            KEEP_TWO_LINE_BREAK: true
        };

        function secs() { return ((new Date().getTime() - T0) / 1000).toFixed(1) + "s"; }
        function result(text) {
            var e = String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ");
            $.writeln(text);
            if (typeof alert === "function") alert(text);
            return '{"ok":true,"message":"' + e + '","log":["' + e + '"]}';
        }

        var layerState = [];
        function unlockLayers(layers) {
            for (var i = 0; i < layers.length; i++) {
                var l = layers[i];
                layerState.push([l, l.locked, l.visible]);
                l.locked = false; l.visible = true;
                unlockLayers(l.layers);
            }
        }
        function restoreLayers() {
            for (var i = layerState.length - 1; i >= 0; i--) {
                try { layerState[i][0].visible = layerState[i][2]; layerState[i][0].locked = layerState[i][1]; } catch (e) {}
            }
        }
        function allText() {
            var c = doc.textFrames, out = [], i, n = c.length;
            for (i = 0; i < n; i++) out.push(c[i]);
            return out;
        }
        function readPayload() {
            var g = $.global, list = [g.VG_PAYLOAD, g.panelPayload, g.vgPayload, g.scriptPayload], i, p;
            for (i = 0; i < list.length; i++) {
                p = list[i];
                if (typeof p === "string") { try { p = eval("(" + p + ")"); } catch (e) { continue; } }
                if (p && typeof p === "object") return p;
            }
            return null;
        }

        var PAY = readPayload();
        if (!PAY || !PAY.libraries) return fail("No libraries received - run this from the panel.");

        var NAME = { small: "Small", rooms: "Room Names", rooms2: "Room Names 2", ceiling: "Ceiling Height", dimensions: "Dimensions" };
        for (var key in NAME) {
            if (PAY.standards && PAY.standards[key] && PAY.standards[key].layerName) {
                NAME[key] = PAY.standards[key].layerName;
            }
        }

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

        function cleanMultiline(raw) {
            var lines = String(raw || "").replace(/\r\n|\n|\u0003|\u2028|\u2029/g, "\r").split("\r");
            var out = [], i, ln;
            for (i = 0; i < lines.length; i++) {
                ln = norm(lines[i]);
                if (ln) out.push(ln);
            }
            return out.join("\r");
        }

        function parseLib(text) {
            var lines = String(text || "").split(/\r\n|\r|\n/), o = { whole: {}, part: {} }, i, cut;
            for (i = 0; i < lines.length; i++) {
                var ln = lines[i].replace(/^\s+|\s+$/g, "");
                if (!ln || ln.charAt(0) === "#") continue;
                var eq = ln.indexOf("=");
                var find = norm(eq > -1 ? ln.substring(0, eq) : ln).toUpperCase();
                var rep = eq > -1 ? ln.substring(eq + 1).replace(/^\s+|\s+$/g, "") : "";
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

        var CEIL = [
            /^\d+(\.\d+)?\s*'\s*(-?\s*\d+\s*"?)?\s*(CEILING|CLG)\.?$/i,
            /^\d+(\.\d+)?\s*FT\.?\s*(CEILING|CLG)\.?$/i,
            /^(?:[A-Z0-9.\-\s]+\/\s*)?(?:SLOPE\s+TO\s+)?\d+(\.\d+)?\s*'\s*(-\s*\d+\s*"?)?\s*(CEILING|CLG)\.?$/i
        ];
        var HEIGHT = /^\d+(\.\d+)?\s*'$/, WORD = /^(CEILING|CLG)\.?$/i;
        var DIMS = [
            /^\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?$/i,
            /^\d+\s*'\s*-\s*\d+(\s+\d+\/\d+)?\s*"?$/,
            /^\d+(\.\d+)?\s*(m|mm|cm)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*(m|mm|cm)$/i
        ];
        function any(list, s) { for (var i = 0; i < list.length; i++) if (list[i].test(s)) return true; return false; }

        function box(tf, s, raw) {
            var b = tf.geometricBounds;
            return { tf: tf, s: s, raw: cleanMultiline(raw), l: b[0], t: b[1], r: b[2], b: b[3], used: false };
        }

        // Exact spatial-grid pairUp from sh_text_clean.jsx (supports horizontal & vertical/rotated pairs)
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
                var lw = Math.max(lo.r - lo.l, 1), lh = Math.max(lo.t - lo.b, 1);
                var cx = Math.floor(lcx / CELL), cy = Math.floor(lcy / CELL), dx, dy;
                for (dx = -1; dx <= 1; dx++) for (dy = -1; dy <= 1; dy++) {
                    var lst = grid[(cx + dx) + "," + (cy + dy)];
                    if (!lst) continue;
                    for (k = 0; k < lst.length; k++) {
                        var up = lst[k];
                        if (up.tf === lo.tf) continue;
                        var uw = Math.max(up.r - up.l, 1), uh = Math.max(up.t - up.b, 1);
                        var ucx = (up.l + up.r) / 2, ucy = (up.t + up.b) / 2;
                        var gap = up.b - lo.t;
                        var ddx = Math.abs(ucx - lcx);
                        var ddy = Math.abs(ucy - lcy);
                        var dist = Math.sqrt(ddx * ddx + ddy * ddy);

                        if (hasCap && dist > maxDistPt) continue;

                        var stackedOk = (gap >= -uh * 0.5 && gap <= uh * CFG.PAIR_MAX_GAP_FACTOR && ddx <= Math.max(uw, lw) * 1.5);
                        var vertOk = false;
                        if (CFG.ALLOW_VERTICAL_PAIR) {
                            var maxHSpread = Math.max(uw, lw) + Math.max(uh, lh) * (CFG.PAIR_MAX_GAP_FACTOR + 0.5);
                            var maxVSpread = Math.max(uh, lh) + Math.max(uw, lw) * (CFG.PAIR_MAX_GAP_FACTOR + 0.5);
                            vertOk = (ddx <= maxHSpread && ddy <= maxVSpread && (ddx + ddy) > 0);
                        }

                        if (!stackedOk && !vertOk) continue;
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

        function classify(frames) {
            var singles = [], pairs = [], words = [], heights = [], buckets = {}, i, j, q;
            for (i = 0; i < frames.length; i++) {
                try {
                    var tf = frames[i], raw = tf.contents;
                    if (!raw || raw.length > CFG.MAX_TEXT_LEN) continue;
                    var s = norm(raw), u = "$" + s.toUpperCase(), target = null, hit = null;
                    if (!s) continue;
                    for (j = 0; j < ORDER.length; j++) {
                        if (LIB[ORDER[j]].whole.hasOwnProperty(u)) { target = ORDER[j]; hit = LIB[target].whole[u]; break; }
                    }
                    if (!target && any(CEIL, s)) target = "ceiling";
                    if (!target && WORD.test(s)) { words.push(box(tf, s, raw)); continue; }
                    if (!target && HEIGHT.test(s)) { heights.push(box(tf, s, raw)); continue; }
                    if (!target && any(DIMS, s)) target = "dimensions";
                    if (target) { singles.push({ tf: tf, target: target, raw: raw, s: s, rep: hit ? hit.rep : "" }); continue; }
                    var bx = null;
                    for (j = 0; j < ORDER.length; j++) {
                        if (!LIB[ORDER[j]].part.hasOwnProperty(u)) continue;
                        var list = LIB[ORDER[j]].part[u];
                        bx = bx || box(tf, s, raw);
                        for (q = 0; q < list.length; q++) {
                            var p = list[q], k = ORDER[j] + ":" + p.key;
                            var bk = buckets[k] || (buckets[k] = { target: ORDER[j], e: p.e, cut: p.cut, A: [], B: [] });
                            bk[p.role].push(bx);
                        }
                    }
                } catch (err) {}
            }
            var hp = pairUp(heights, words, CFG.CEILING_PAIR_MAX_DIST_PT);
            for (i = 0; i < hp.length; i++) pairs.push({ a: hp[i][0], b: hp[i][1], target: "ceiling", e: null });
            for (i = 0; i < words.length; i++) if (!words[i].used) singles.push({ tf: words[i].tf, target: "ceiling", raw: words[i].raw, s: words[i].s, rep: "" });
            for (var key2 in buckets) {
                var B = buckets[key2], A = [], C = [];
                for (i = 0; i < B.A.length; i++) if (!B.A[i].used) A.push(B.A[i]);
                for (i = 0; i < B.B.length; i++) if (!B.B[i].used) C.push(B.B[i]);
                var rp = pairUp(A, C, CFG.PAIR_MAX_DIST_PT);
                for (i = 0; i < rp.length; i++) pairs.push({ a: rp[i][0], b: rp[i][1], target: B.target, e: B.e, cut: B.cut });
            }
            return { singles: singles, pairs: pairs };
        }

        function styled(orig, rep) {
            if (!CFG.KEEP_CASE) return rep;
            var letters = orig.replace(/[^A-Za-z]/g, "");
            return (letters.length && orig === orig.toUpperCase()) ? rep.toUpperCase() : rep;
        }
        function clg(str) {
            return String(str).replace(/\bCLG\b\.?/gi, function (m) {
                var l = m.replace(/[^A-Za-z]/g, "");
                return l === l.toUpperCase() ? "CEILING" : (l === l.toLowerCase() ? "ceiling" : "Ceiling");
            });
        }
        function joinTwoLines(partA, partB) {
            var sep = CFG.KEEP_TWO_LINE_BREAK ? "\r" : " ";
            return partA + sep + partB;
        }
        function keepMultiRename(raw, s, rep) {
            var st = styled(s, rep);
            var cleanedRaw = cleanMultiline(raw);
            if (cleanedRaw.indexOf("\r") === -1) return st;
            var rawLines = cleanedRaw.split("\r");
            var firstLineWords = rawLines[0].split(/\s+/).length;
            var repWords = st.split(/\s+/);
            if (repWords.length > firstLineWords) {
                return joinTwoLines(repWords.slice(0, firstLineWords).join(" "), repWords.slice(firstLineWords).join(" "));
            }
            return st;
        }

        // Match target layer or any sublayer inside it
        function findWantedLayerName(tf, wanted) {
            try {
                var p = tf.layer;
                while (p && p.typename === "Layer") {
                    if (wanted[p.name]) return p.name;
                    p = p.parent;
                }
            } catch (e) {}
            return null;
        }

        var centered = 0, alreadyCentered = 0, centerFailed = 0;
        function centerFrame(tf) {
            try {
                var tr = tf.textRange;
                if (tr.justification === Justification.CENTER) { alreadyCentered++; return; }
                var lk = tf.locked;
                if (lk) tf.locked = false;
                var pos = tf.position;
                tr.justification = Justification.CENTER;
                tf.position = pos;
                if (lk) tf.locked = true;
                centered++;
            } catch (e) { centerFailed++; }
        }

        var joined = 0, renamed = 0, failed = 0;
        STEP = "processing";
        try {
            unlockLayers(doc.layers);
            var wanted = {}, all = allText(), i;
            wanted[NAME.small] = "small";
            wanted[NAME.rooms] = "rooms";
            wanted[NAME.rooms2] = "rooms2";
            wanted[NAME.ceiling] = "ceiling";

            var byLayer = {};
            for (i = 0; i < all.length; i++) {
                var ln = findWantedLayerName(all[i], wanted);
                if (ln) (byLayer[ln] = byLayer[ln] || []).push(all[i]);
            }

            for (var name in byLayer) {
                var found = classify(byLayer[name]);
                for (i = 0; i < found.singles.length; i++) {
                    var it = found.singles[i];
                    try {
                        var next = it.rep ? keepMultiRename(it.raw, it.s, it.rep) : (it.target === "ceiling" ? clg(it.raw) : it.raw);
                        if (next !== it.raw) { it.tf.contents = next; renamed++; }
                    } catch (e) { failed++; }
                }
                for (i = 0; i < found.pairs.length; i++) {
                    var p = found.pairs[i], text;
                    try {
                        if (!p.e) {
                            text = clg(norm(p.a.s + " " + p.b.s)); // ceiling height + CEILING: one line
                        } else if (p.e.rep) {
                            var styledRep = styled(p.a.s + " " + p.b.s, p.e.rep);
                            var rw = styledRep.split(/\s+/);
                            text = (CFG.KEEP_TWO_LINE_BREAK && rw.length >= 2)
                                ? joinTwoLines(rw.slice(0, p.cut).join(" "), rw.slice(p.cut).join(" "))
                                : styledRep;
                        } else {
                            text = joinTwoLines(p.a.raw || p.a.s, p.b.raw || p.b.s);
                        }
                        p.a.tf.contents = text;
                        try { p.b.tf.remove(); } catch (eRm) { p.b.tf.contents = ""; }
                        joined++;
                    } catch (e2) { failed++; }
                }
            }

            var allAfterMerge = allText();
            for (i = 0; i < allAfterMerge.length; i++) {
                centerFrame(allAfterMerge[i]);
            }
        } finally {
            restoreLayers();
        }
        var totalFailed = failed + centerFailed;
        return result(
            "Joined " + joined + ", renamed " + renamed +
            ", centered " + centered + ", already centered " + alreadyCentered +
            ", failed " + totalFailed + " in " + secs()
        );
    }
    try { return main(); }
    catch (err) { return fail("Script error at step '" + STEP + "', line " + err.line + ": " + err.message); }
})();
