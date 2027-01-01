#target illustrator
// jsx/1sh_text.jsx - batched text sorter + partial match: only MOVES text to layers. Each run changes a limited number of texts; run until remaining = 0.
(function () {
    var CFG = {
        BATCH_SIZE: 300,      // max texts changed per run
        MAX_SECONDS: 20,      // max time spent changing per run
        SHOW_ALERT: false,    // true = also show a pop-up after each run
        LOG: true,            // timing log: Desktop/vg_log.txt
        MAX_LEN: 80,
        PARTIAL_LAYER: "Partial Match",
        MAX_DIST: 120         // split label pairing distance (pt)
    };
    var STEP = "start";
    var T_START = new Date().getTime();
    function mark(text) {   // written at once, so it survives a freeze
        if (!CFG.LOG) return;
        try {
            var f = new File(Folder.desktop + "/vg_log.txt");
            f.open("a");
            f.writeln(new Date().toTimeString().substr(0, 8) + "  +" + ((new Date().getTime() - T_START) / 1000).toFixed(1) + "s  " + text);
            f.close();
        } catch (e) {}
    }
    mark("script started");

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
    // Dimensions are checked in small pieces: one big pattern took minutes on texts like "2x6 wall"
    var SIDE = /^\d+(\.\d+)? ?'?( ?- ?\d+( \d+\/\d+)? ?"?)?$/;        // one side of  12'-6" x 10'
    var FEET_IN = /^\d+ ?' ?- ?\d+( \d+\/\d+)? ?"?$/;                    // 9'-0"
    var METRIC_A = /^\d+(\.\d+)? ?(m|mm|cm)?$/i, METRIC_B = /^\d+(\.\d+)? ?(m|mm|cm)$/i;
    function isDim(s) {   // s is already normalised (single spaces, trimmed)
        if (!/^\d/.test(s) || !/[\d'"m]$/i.test(s)) return false;   // rejects "2x6 wall" at once
        var p = s.split(/[x\u00D7]/i);
        if (p.length === 1) return FEET_IN.test(s);
        if (p.length !== 2) return false;
        var l = p[0].replace(/ $/, ""), r = p[1].replace(/^ /, "");
        return (SIDE.test(l) && SIDE.test(r)) || (METRIC_A.test(l) && METRIC_B.test(r));
    }
    function any(list, s) { for (var i = 0; i < list.length; i++) if (list[i].test(s)) return true; return false; }

    // whole-word match: "Seat" matches "Shower with Seat" but not "Seating"
    function contains(text, word) {
        var at = text.indexOf(word), edge = /[A-Z0-9]/;
        while (at > -1) {
            var before = text.charAt(at - 1), after = text.charAt(at + word.length);
            if (!(edge.test(word.charAt(0)) && edge.test(before)) &&
                !(edge.test(word.charAt(word.length - 1)) && edge.test(after))) return true;
            at = text.indexOf(word, at + 1);
        }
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

        // partial match keywords: "Seat"  or  "OPT. = Options"
        var rules = [], plines = String(PAY.libraries.partial || "").split(/\r\n|\r|\n/);
        for (i = 0; i < plines.length; i++) {
            var pl = norm(plines[i]);
            if (!pl || pl.charAt(0) === "#") continue;
            var at = pl.indexOf("=");
            var word = norm(at > -1 ? pl.substring(0, at) : pl).replace(/^"|"$/g, "").toUpperCase();
            var dest = at > -1 ? norm(pl.substring(at + 1)).replace(/^"|"$/g, "") : "";
            if (word) rules.push({ word: word, layer: dest || CFG.PARTIAL_LAYER });
        }

        // ---------- read and match (changes nothing) ----------
        STEP = "reading text";
        mark("reading text");
        var skip = {};
        skip[NAME.small] = skip[NAME.rooms] = skip[NAME.rooms2] = skip[NAME.ceiling] = true;

        for (i = 0; i < rules.length; i++) skip[rules[i].layer] = true;

        var jobs = [], words2 = [], heights = [], buckets = {}, empty = 0;
        function box(tf, s) { var r = tf.geometricBounds; return { tf: tf, s: s, l: r[0], t: r[1], r: r[2], b: r[3], used: false }; }
        var coll = doc.textFrames, total = coll.length;
        var tPrev = new Date().getTime(), lastRaw = "";
        function slow(n) {   // logs any text that took over 1 second
            var now = new Date().getTime();
            if (now - tPrev > 1000) mark("SLOW text " + n + " took " + ((now - tPrev) / 1000).toFixed(1) + "s: " + esc(lastRaw));
            if (n % 10 === 0) mark("read " + n);
            tPrev = now;
        }
        for (i = 0; i < total; i++) {
            if (i) slow(i - 1);
            lastRaw = "";
            try {
                var tf = coll[i];
                var got = new Date().getTime();
                var raw = tf.contents;
                lastRaw = raw;
                if (new Date().getTime() - got > 1000) mark("SLOW contents on text " + i);
                if (!raw || !/[^\s\u0003\u2028\u2029]/.test(raw)) { empty++; continue; }   // empty <Type>
                if (skip[tf.layer.name]) continue;
                if (raw.length > CFG.MAX_LEN) { jobs.push({ tf: tf, s: norm(raw) }); continue; }
                var s = norm(raw), u = "$" + s.toUpperCase(), target = null, hit = null;
                for (j = 0; j < ORDER.length; j++) {
                    if (LIB[ORDER[j]].whole.hasOwnProperty(u)) { target = ORDER[j]; hit = LIB[target].whole[u]; break; }
                }
                if (!target && /(CEILING|CLG)\.?$/i.test(s) && any(CEIL, s)) target = "ceiling";
                if (!target && WORD.test(s)) { words2.push(box(tf, s)); continue; }
                if (!target && HEIGHT.test(s)) { heights.push(box(tf, s)); continue; }
                if (!target && isDim(s)) target = "dimensions";
                if (target) {
                    var text = hit && hit.rep ? styled(s, hit.rep) : (target === "ceiling" ? clg(raw) : raw);
                    jobs.push({ tf: tf, target: target, text: text !== raw ? text : null });
                    continue;
                }
                var bx = null;
                for (j = 0; j < ORDER.length; j++) {
                    if (!LIB[ORDER[j]].part.hasOwnProperty(u)) continue;
                    var list = LIB[ORDER[j]].part[u];
                    bx = bx || box(tf, s);
                    for (q = 0; q < list.length; q++) {
                        var p = list[q], k = ORDER[j] + ":" + p.id;
                        var bk = buckets[k] || (buckets[k] = { target: ORDER[j], e: p.e, cut: p.cut, A: [], B: [] });
                        bk[p.role].push(bx);
                    }
                }
                if (!bx) jobs.push({ tf: tf, s: s });
                else jobs.push({ box: bx });
            } catch (err) {}
        }

        // ---------- pair split labels ----------
        if (total) slow(total - 1);
        STEP = "pairing";
        mark("pairing: heights " + heights.length + ", CEILING words " + words2.length);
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
        var paired = [];
        mark("pairing heights");
        pair(heights, words2, function (h, w) { paired.push({ tf: h.tf, tf2: w.tf, target: "ceiling", text: clg(h.s + " " + w.s) }); });
        for (i = 0; i < words2.length; i++) if (!words2[i].used) paired.push({ tf: words2[i].tf, target: "ceiling", text: clg(words2[i].s) });
        for (i = 0; i < heights.length; i++) if (!heights[i].used) jobs.push({ tf: heights[i].tf, s: heights[i].s });
        function makeSplit(bk) {
            return function (first, second) {
                var text;
                if (bk.e.rep) {
                    var w = styled(first.s + " " + second.s, bk.e.rep).split(/\s+/);
                    text = w.length > 1 ? w.slice(0, bk.cut).join(" ") + "\r" + w.slice(bk.cut).join(" ") : w[0];
                } else text = first.s + "\r" + second.s;
                paired.push({ tf: first.tf, tf2: second.tf, target: bk.target, text: text });
            };
        }
        mark("pairing split labels");
        for (j = 0; j < ORDER.length; j++) {
            for (var bkey in buckets) if (buckets[bkey].target === ORDER[j]) pair(buckets[bkey].A, buckets[bkey].B, makeSplit(buckets[bkey]));
        }
        var all = paired;   // matched work first, center-only work last
        for (i = 0; i < jobs.length; i++) if (jobs[i].target) all.push(jobs[i]);
        for (i = 0; i < jobs.length; i++) {
            if (jobs[i].target) continue;
            if (!jobs[i].box) all.push(jobs[i]);
            else if (!jobs[i].box.used) all.push({ tf: jobs[i].box.tf, s: jobs[i].box.s });
        }
        mark("partial match");
        var moves = [], partial = 0;   // move only, no text edits
        for (i = 0; i < all.length; i++) {
            var one = all[i];
            if (one.target) {   // exact / pattern / split matches take priority
                moves.push({ tf: one.tf, layer: NAME[one.target] });
                if (one.tf2) moves.push({ tf: one.tf2, layer: NAME[one.target] });
                continue;
            }
            if (!rules.length || one.tf.layer.name === NAME.dimensions) continue;
            var upper = String(one.s).toUpperCase();
            for (j = 0; j < rules.length; j++) {
                if (contains(upper, rules[j].word)) { moves.push({ tf: one.tf, layer: rules[j].layer }); partial++; break; }
            }
        }
        all = moves;
        var readTime = secs(T0);

        // ---------- apply, one complete job at a time, until the batch is full ----------
        STEP = "applying";
        mark("moving " + all.length + " texts");
        var states = [], layers = {};
        function unlock(set) {
            for (var n = 0; n < set.length; n++) {
                var l = set[n];
                states.push([l, l.locked, l.visible]);
                l.locked = false; l.visible = true;
                unlock(l.layers);
            }
        }
        function findLayer(set, name) {
            for (var n = 0; n < set.length; n++) {
                if (set[n].name === name) return set[n];
                var sub = findLayer(set[n].layers, name);
                if (sub) return sub;
            }
            return null;
        }
        function getLayer(name) {
            if (!layers[name]) {
                layers[name] = findLayer(doc.layers, name);
                if (!layers[name]) { layers[name] = doc.layers.add(); layers[name].name = name; }
            }
            return layers[name];
        }
        function cropped(item) {
            var p = item.parent, r = null, n;
            while (p && p.typename === "GroupItem") {
                if (p.clipped) {
                    var cb = null;
                    for (n = 0; n < p.pathItems.length && !cb; n++) if (p.pathItems[n].clipping) cb = p.pathItems[n].geometricBounds;
                    for (n = 0; n < p.compoundPathItems.length && !cb; n++) {
                        var cp = p.compoundPathItems[n];
                        if (cp.pathItems.length && cp.pathItems[0].clipping) cb = cp.geometricBounds;
                    }
                    if (!cb) return true;
                    r = r || item.geometricBounds;
                    if (r[0] < cb[0] - 0.5 || r[2] > cb[2] + 0.5 || r[1] > cb[1] + 0.5 || r[3] < cb[3] - 0.5) return true;
                }
                p = p.parent;
            }
            return false;
        }
        var changed = 0, failed = 0, remaining = 0, start = new Date().getTime();
        try {
            unlock(doc.layers);
            for (i = 0; i < all.length; i++) {
                if (changed >= CFG.BATCH_SIZE || new Date().getTime() - start > CFG.MAX_SECONDS * 1000) {
                    remaining = all.length - i;
                    break;
                }
                var job = all[i];
                if (i % 25 === 0) mark("move " + i);
                try {
                    var item = job.tf, did = false, lk = item.locked;
                    if (lk) item.locked = false;
                    var layer = getLayer(job.layer);
                    if (item.parent !== layer && !cropped(item)) {
                        item.move(layer, ElementPlacement.PLACEATEND);
                        did = true;
                    }
                    if (lk) item.locked = true;
                    if (did) changed++;
                } catch (e2) { failed++; }
            }
        } finally {
            for (i = states.length - 1; i >= 0; i--) {
                try { states[i][0].visible = states[i][2]; states[i][0].locked = states[i][1]; } catch (e3) {}
            }
        }
        var summary = (remaining && changed ? "Batch done - run again. " : "Finished. ") +
            "Moved " + changed + ", failed " + failed + ", remaining " + remaining +
            " of " + total + " texts, empty skipped " + empty + ", partial matches " + partial + " | read " + readTime + "s, apply " + secs(start) + "s";
        $.writeln(summary);
        mark(summary);
        return reply(true, summary, remaining, changed);
    }

    try { return main(); }
    catch (err) { return reply(false, "Script error at step '" + STEP + "', line " + err.line + ": " + err.message); }
})();
