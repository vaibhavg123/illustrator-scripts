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
        for (var key in NAME) if (PAY.standards && PAY.standards[key] && PAY.standards[key].layerName) NAME[key] = PAY.standards[key].layerName;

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

        // Preserve internal line breaks (\r) while cleaning each line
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

        function getAngleDeg(tf) {
            try {
                var m = tf.matrix;
                if (m) return Math.atan2(m.mValueB, m.mValueA) * 180 / Math.PI;
            } catch (e) {}
            return 0;
        }
        function sameOrientation(degA, degB) {
            var diff = Math.abs(degA - degB) % 360;
            if (diff > 180) diff = 360 - diff;
            return diff <= 15;
        }
        function isVerticalDeg(deg) {
            var a = Math.abs(deg) % 180;
            return (a >= 75 && a <= 105);
        }

        function box(tf, s, raw) {
            var b = tf.geometricBounds;
            return {
                tf: tf,
                s: s,
                raw: cleanMultiline(raw),
                l: b[0], t: b[1], r: b[2], b: b[3],
                ang: getAngleDeg(tf),
                used: false
            };
        }

        // Nearest pairs within 120 pt, supporting both horizontal and vertical (rotated) stacked texts
        function pairUp(A, B) {
            var CELL = 120, grid = {}, cand = [], out = [], i, k, dx, dy;
            for (i = 0; i < A.length; i++) {
                var key = Math.floor((A[i].l + A[i].r) / 2 / CELL) + "," + Math.floor((A[i].t + A[i].b) / 2 / CELL);
                (grid[key] = grid[key] || []).push(A[i]);
            }
            for (i = 0; i < B.length; i++) {
                var lo = B[i], x = (lo.l + lo.r) / 2, y = (lo.t + lo.b) / 2;
                var lw = Math.max(lo.r - lo.l, 1), lh = Math.max(lo.t - lo.b, 1);
                for (dx = -1; dx <= 1; dx++) for (dy = -1; dy <= 1; dy++) {
                    var cell = grid[(Math.floor(x / CELL) + dx) + "," + (Math.floor(y / CELL) + dy)];
                    if (!cell) continue;
                    for (k = 0; k < cell.length; k++) {
                        var up = cell[k];
                        if (up.tf === lo.tf) continue;
                        if (!sameOrientation(up.ang, lo.ang)) continue; // don't mix horizontal & vertical

                        var uw = Math.max(up.r - up.l, 1), uh = Math.max(up.t - up.b, 1);
                        var ucx = (up.l + up.r) / 2, ucy = (up.t + up.b) / 2;
                        var ax = Math.abs(ucx - x), ay = Math.abs(ucy - y);
                        var d = Math.sqrt(ax * ax + ay * ay);
                        if (d > 120) continue;

                        var ok = false;
                        if (isVerticalDeg(up.ang)) {
                            // Vertical text: stacked side-by-side horizontally, aligned vertically
                            var hGap = Math.max(0, Math.max(up.l, lo.l) - Math.min(up.r, lo.r));
                            var lineThick = Math.max(uw, lw);
                            ok = (hGap <= lineThick * 2.5 && ay <= Math.max(uh, lh) * 1.5);
                        } else {
                            // Horizontal text: stacked vertically, or side-by-side
                            var gap = up.b - lo.t;
                            var stacked = (gap >= -uh * 0.5 && gap <= uh * 2.5 && ax <= Math.max(uw, lw) * 1.5);
                            var side = (ax <= Math.max(uw, lw) + Math.max(uh, lh) * 2.5 && ay <= Math.max(uh, lh) * 1.5 && ax + ay > 0);
                            ok = stacked || side;
                        }
                        if (ok) cand.push({ u: up, l: lo, d: d });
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
            for (i = 0; i < frames.length; i++) {
                try {
                    var tf = frames[i], raw = tf.contents;
                    if (!raw || raw.length > 80) continue;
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
            var hp = pairUp(heights, words);
            for (i = 0; i < hp.length; i++) pairs.push({ a: hp[i][0], b: hp[i][1], target: "ceiling", e: null });
            for (i = 0; i < words.length; i++) if (!words[i].used) singles.push({ tf: words[i].tf, target: "ceiling", raw: words[i].raw, s: words[i].s, rep: "" });
            for (var key2 in buckets) {
                var B = buckets[key2], A = [], C = [];
                for (i = 0; i < B.A.length; i++) if (!B.A[i].used) A.push(B.A[i]);
                for (i = 0; i < B.B.length; i++) if (!B.B[i].used) C.push(B.B[i]);
                var rp = pairUp(A, C);
                for (i = 0; i < rp.length; i++) pairs.push({ a: rp[i][0], b: rp[i][1], target: B.target, e: B.e, cut: B.cut });
            }
            return { singles: singles, pairs: pairs };
        }

        function styled(orig, rep) {
            return (/[A-Za-z]/.test(orig) && orig === orig.toUpperCase()) ? rep.toUpperCase() : rep;
        }
        function clg(str) {
            return String(str).replace(/\bCLG\b\.?/gi, function (m) {
                var l = m.replace(/[^A-Za-z]/g, "");
                return l === l.toUpperCase() ? "CEILING" : (l === l.toLowerCase() ? "ceiling" : "Ceiling");
            });
        }

        // Keep multiline break when renaming a single frame that was already multiline
        function keepMultiRename(raw, s, rep) {
            var st = styled(s, rep);
            var cleanedRaw = cleanMultiline(raw);
            if (cleanedRaw.indexOf("\r") === -1) return st;
            var rawLines = cleanedRaw.split("\r");
            var firstLineWords = rawLines[0].split(/\s+/).length;
            var repWords = st.split(/\s+/);
            if (repWords.length > firstLineWords) {
                return repWords.slice(0, firstLineWords).join(" ") + "\r" + repWords.slice(firstLineWords).join(" ");
            }
            return st;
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
            wanted[NAME.small] = "small"; wanted[NAME.rooms] = "rooms"; wanted[NAME.rooms2] = "rooms2"; wanted[NAME.ceiling] = "ceiling";
            var byLayer = {};
            for (i = 0; i < all.length; i++) {
                var n = all[i].layer.name;
                if (wanted[n]) (byLayer[n] = byLayer[n] || []).push(all[i]);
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
                        // Combined midpoint of both original frames (works for horizontal & vertical)
                        var targetCx = (Math.min(p.a.l, p.b.l) + Math.max(p.a.r, p.b.r)) / 2;
                        var targetCy = (Math.max(p.a.t, p.b.t) + Math.min(p.a.b, p.b.b)) / 2;

                        if (!p.e) {
                            text = clg(p.a.s + " " + p.b.s);              // ceiling height + CEILING: one line
                        } else if (p.e.rep) {
                            var w = styled(p.a.s + " " + p.b.s, p.e.rep).split(/\s+/);
                            text = w.length > 1 ? w.slice(0, p.cut).join(" ") + "\r" + w.slice(p.cut).join(" ") : w[0];
                        } else {
                            text = (p.a.raw || p.a.s) + "\r" + (p.b.raw || p.b.s);
                        }
                        p.a.tf.contents = text;
                        p.b.tf.remove();

                        // Re-center joined multiline frame onto the original combined midpoint
                        try {
                            var nb = p.a.tf.geometricBounds;
                            var curCx = (nb[0] + nb[2]) / 2;
                            var curCy = (nb[1] + nb[3]) / 2;
                            p.a.tf.translate(targetCx - curCx, targetCy - curCy);
                        } catch (ePos) {}

                        joined++;
                    } catch (e2) { failed++; }
                }
            }

            // Refresh flat list after removals so removed frames aren't touched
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
