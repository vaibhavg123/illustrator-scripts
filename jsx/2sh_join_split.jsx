#target illustrator
// join_sh_text_clean.jsx - joins split labels on the sorted layers. Run until remaining = 0.
    
(function () {
    var CFG = {
        BATCH_SIZE: 300,      // max texts changed per run
        MAX_SECONDS: 20,      // max time spent changing per run
        SHOW_ALERT: true,     // false once the panel repeats runs by itself
        MAX_LEN: 80,
        MAX_DIST: 120         // split label pairing distance (pt)
    };
    var STEP = "start";

    function esc(s) { return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " "); }
    function reply(ok, text, remaining, progressed) {
        if (CFG.SHOW_ALERT && typeof alert === "function") alert(text);
        return '{"ok":' + ok + ',"remaining":' + (remaining || 0) + ',"progressed":' + (progressed || 0) +
            ',"message":"' + esc(text) + '","error":"' + (ok ? "" : esc(text)) + '","log":["' + esc(text) + '"]}';
    }

    function norm(s) {
        return String(s).replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"').replace(/''/g, '"')
            .replace(/[\u2013\u2014]/g, "-").replace(/[\r\n\u0003\u2028\u2029\t]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    }
    function styled(orig, rep) { return (/[A-Za-z]/.test(orig) && orig === orig.toUpperCase()) ? rep.toUpperCase() : rep; }
    function clg(str) {
        return String(str).replace(/\bCLG\b\.?/gi, function (m) {
            var l = m.replace(/[^A-Za-z]/g, "");
            return l === l.toUpperCase() ? "CEILING" : (l === l.toLowerCase() ? "ceiling" : "Ceiling");
        });
    }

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

    function isAlreadyJoined(t, kind) {
        if (kind === "ceiling" && any(CEIL, t)) return true;
        if (kind === "dimensions" && any(DIMS, t)) return true;
        return false;
    }

    function main() {
        if (!app.documents.length) return reply(false, "Open a document first.");
        var doc = app.activeDocument, T0 = new Date().getTime();
        function secs(from) { return ((new Date().getTime() - from) / 1000).toFixed(1); }

        // ---------- payload and libraries ----------
        STEP = "libraries";
        var g = $.global, cand = [g.VG_PAYLOAD, g.panelPayload, g.vgPayload, g.scriptPayload], PAY = null, i, j, q;
        for (i = 0; i < cand.length && !PAY; i++) {
            var c = cand[i];
            if (typeof c === "string") { try { c = eval("(" + c + ")"); } catch (e) { c = null; } }
            if (c && typeof c === "object") PAY = c;
        }
        if (!PAY || !PAY.libraries) return reply(false, "No libraries received - run this from the panel.");

        var NAME = { small: "Small", rooms: "Room Names", rooms2: "Room Names 2", ceiling: "Ceiling Height", dimensions: "Dimensions" };
        for (var key in NAME) if (PAY.standards && PAY.standards[key] && PAY.standards[key].layerName) NAME[key] = PAY.standards[key].layerName;

        var ORDER = ["small", "rooms", "rooms2", "ceiling"], LIB = {};
        for (j = 0; j < ORDER.length; j++) {
            var lines = String(PAY.libraries[ORDER[j]] || "").split(/\r\n|\r|\n/), lib = { whole: {}, part: {} };
            for (i = 0; i < lines.length; i++) {
                var ln = lines[i].replace(/^\s+|\s+$/g, "");
                if (!ln || ln.charAt(0) === "#") continue;
                var eq = ln.indexOf("="), find = norm(eq > -1 ? ln.substring(0, eq) : ln).toUpperCase();
                if (!find) continue;
                var entry = { rep: eq > -1 ? ln.substring(eq + 1).replace(/^\s+|\s+$/g, "") : "" }, words = find.split(" ");
                lib.whole["$" + find] = entry;
                for (q = 1; q < words.length; q++) {
                    var a = "$" + words.slice(0, q).join(" "), b = "$" + words.slice(q).join(" "), id = i + ":" + q;
                    (lib.part[a] = lib.part[a] || []).push({ id: id, e: entry, cut: q, role: "A" });
                    (lib.part[b] = lib.part[b] || []).push({ id: id, e: entry, cut: q, role: "B" });
                }
            }
            LIB[ORDER[j]] = lib;
        }

        STEP = "reading text";
        var group = {}, coll = doc.textFrames, total = coll.length;
        group[NAME.small] = "small";
        group[NAME.rooms] = "rooms";
        group[NAME.rooms2] = "rooms2";
        group[NAME.ceiling] = "ceiling";
        group[NAME.dimensions] = "dimensions";

        var jobs = [];
        var words = [], heights = [], buckets = {};
        function box(tf, s) { var r = tf.geometricBounds; return { tf: tf, s: s, l: r[0], t: r[1], r: r[2], b: r[3], used: false }; }
        for (i = 0; i < total; i++) {
            try {
                var tf = coll[i], kind = group[tf.layer.name];
                if (!kind) continue;
                var raw = tf.contents;
                if (!raw || raw.length > CFG.MAX_LEN) continue;
                var t = norm(raw), u = "$" + t.toUpperCase();
                if (!LIB[kind]) continue;
                if (LIB[kind].whole.hasOwnProperty(u) || isAlreadyJoined(t, kind)) continue;
                if (kind === "ceiling" && WORD.test(t)) { words.push(box(tf, t)); continue; }
                if (kind === "ceiling" && HEIGHT.test(t)) { heights.push(box(tf, t)); continue; }
                if (!LIB[kind].part.hasOwnProperty(u)) continue;
                var list = LIB[kind].part[u], bx = box(tf, t);
                for (q = 0; q < list.length; q++) {
                    var p = list[q], k = kind + ":" + p.id;
                    var bk = buckets[k] || (buckets[k] = { e: p.e, cut: p.cut, A: [], B: [] });
                    bk[p.role].push(bx);
                }
            } catch (err) {}
        }
        STEP = "pairing";
        function pair(A, B, make) {
            var D = CFG.MAX_DIST, grid = {}, found = [], m, n, dx, dy;
            for (m = 0; m < A.length; m++) {
                if (A[m].used) continue;
                var cell = Math.floor((A[m].l + A[m].r) / 2 / D) + "," + Math.floor((A[m].t + A[m].b) / 2 / D);
                (grid[cell] = grid[cell] || []).push(A[m]);
            }
            for (m = 0; m < B.length; m++) {
                var lo = B[m];
                if (lo.used) continue;
                var x = (lo.l + lo.r) / 2, y = (lo.t + lo.b) / 2, lw = Math.max(lo.r - lo.l, 1), lh = Math.max(lo.t - lo.b, 1);
                for (dx = -1; dx <= 1; dx++) for (dy = -1; dy <= 1; dy++) {
                    var near = grid[(Math.floor(x / D) + dx) + "," + (Math.floor(y / D) + dy)] || [];
                    for (n = 0; n < near.length; n++) {
                        var up = near[n], uw = Math.max(up.r - up.l, 1), uh = Math.max(up.t - up.b, 1);
                        var ax = Math.abs((up.l + up.r) / 2 - x), ay = Math.abs((up.t + up.b) / 2 - y);
                        var d = Math.sqrt(ax * ax + ay * ay), gap = up.b - lo.t;
                        if (d > D || up === lo) continue;
                        var stacked = gap >= -uh * 0.5 && gap <= uh * 2 && ax <= Math.max(uw, lw) * 1.5;
                        var side = ax <= Math.max(uw, lw) + Math.max(uh, lh) * 2.5 && ay <= Math.max(uh, lh) + Math.max(uw, lw) * 2.5 && ax + ay > 0;
                        if (stacked || side) found.push({ u: up, l: lo, d: d });
                    }
                }
            }
            found.sort(function (p1, p2) { return p1.d - p2.d; });
            for (m = 0; m < found.length; m++) {
                if (found[m].u.used || found[m].l.used) continue;
                found[m].u.used = found[m].l.used = true;
                make(found[m].u, found[m].l);
            }
        }
        pair(heights, words, function (h, w) { jobs.push({ tf: h.tf, tf2: w.tf, text: clg(h.s + " " + w.s) }); });
        function make(bk) {
            return function (first, second) {
                var text = first.s + "\r" + second.s;
                if (bk.e.rep) {
                    var w = styled(first.s + " " + second.s, bk.e.rep).split(/\s+/);
                    text = w.length > 1 ? w.slice(0, bk.cut).join(" ") + "\r" + w.slice(bk.cut).join(" ") : w[0];
                }
                jobs.push({ tf: first.tf, tf2: second.tf, text: text });
            };
        }
        for (var key2 in buckets) pair(buckets[key2].A, buckets[key2].B, make(buckets[key2]));

        STEP = "applying";
        var states = [], changed = 0, failed = 0, remaining = 0, start = new Date().getTime();
        function unlock(set) {
            for (var n = 0; n < set.length; n++) {
                states.push([set[n], set[n].locked, set[n].visible]);
                set[n].locked = false; set[n].visible = true;
                unlock(set[n].layers);
            }
        }
        try {
            unlock(doc.layers);
            for (i = 0; i < jobs.length; i++) {
                if (changed >= CFG.BATCH_SIZE || new Date().getTime() - start > CFG.MAX_SECONDS * 1000) { remaining = jobs.length - i; break; }
                try {
                    var job = jobs[i];
                    if (!job.tf || job.tf.contents === job.text) continue;
                    var lk = job.tf.locked;
                    if (lk) job.tf.locked = false;
                    job.tf.contents = job.text;
                    if (job.tf2) {
                        try { job.tf2.remove(); } catch (eRem) {}
                    }
                    if (lk) job.tf.locked = true;
                    changed++;
                } catch (e2) { failed++; }
            }
        } finally {
            for (i = states.length - 1; i >= 0; i--) {
                try { states[i][0].visible = states[i][2]; states[i][0].locked = states[i][1]; } catch (e3) {}
            }
        }
        var summary = (remaining && changed ? "Batch done - run again. " : "Finished. ") + "Joined " + changed +
            ", failed " + failed + ", remaining " + remaining + " | " + secs(T0) + "s";
        return reply(true, summary, remaining, changed);
    }

    try { return main(); }
    catch (err) { return reply(false, "Script error at step '" + STEP + "', line " + err.line + ": " + err.message); }
})();
