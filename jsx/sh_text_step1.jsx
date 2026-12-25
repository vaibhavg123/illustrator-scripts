#target illustrator
// sh_text_clean.jsx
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
    // outline view redraws far less on path-heavy files (menu command is a toggle)
    function toggleOutline() { try { app.executeMenuCommand("preview"); } catch (e) {} }
    function allText() {   // flat list: no walking through graphic groups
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
        return String(s).replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"')
            .replace(/[\r\n\u0003\u2028\u2029\t]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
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
    var ORDER = ["small", "rooms", "rooms2", "ceiling"];   // same priority as the old script
    var LIB = {};
    for (var o = 0; o < ORDER.length; o++) LIB[ORDER[o]] = parseLib(PAY.libraries[ORDER[o]]);

    var CEIL = [/^\d+(\.\d+)?\s*'\s*(-?\s*\d+\s*"?)?\s*(CEILING|CLG)\.?$/i, /^\d+(\.\d+)?\s*FT\.?\s*(CEILING|CLG)\.?$/i];
    var HEIGHT = /^\d+(\.\d+)?\s*'$/, WORD = /^(CEILING|CLG)\.?$/i;
    var DIMS = [
        /^\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?$/i,
        /^\d+\s*'\s*-\s*\d+(\s+\d+\/\d+)?\s*"?$/,
        /^\d+(\.\d+)?\s*(m|mm|cm)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*(m|mm|cm)$/i
    ];
    function any(list, s) { for (var i = 0; i < list.length; i++) if (list[i].test(s)) return true; return false; }

    function box(tf, s) { var b = tf.geometricBounds; return { tf: tf, s: s, l: b[0], t: b[1], r: b[2], b: b[3], used: false }; }

    function pairUp(A, B) {   // nearest pairs within 120 pt, via a grid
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
                    var up = cell[k], uw = Math.max(up.r - up.l, 1), uh = Math.max(up.t - up.b, 1);
                    var ax = Math.abs((up.l + up.r) / 2 - x), ay = Math.abs((up.t + up.b) / 2 - y);
                    var d = Math.sqrt(ax * ax + ay * ay), gap = up.b - lo.t;
                    if (d > 120) continue;
                    var stacked = gap >= -uh * 0.5 && gap <= uh * 2 && ax <= Math.max(uw, lw) * 1.5;
                    var side = ax <= Math.max(uw, lw) + Math.max(uh, lh) * 2.5 && ay <= Math.max(uh, lh) + Math.max(uw, lw) * 2.5 && ax + ay > 0;
                    if (stacked || side) cand.push({ u: up, l: lo, d: d });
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

    // returns { singles: [{tf,target,raw,s,rep}], pairs: [{a,b,target,e,cut}] }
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
                if (!target && WORD.test(s)) { words.push(box(tf, s)); continue; }
                if (!target && HEIGHT.test(s)) { heights.push(box(tf, s)); continue; }
                if (!target && any(DIMS, s)) target = "dimensions";
                if (target) { singles.push({ tf: tf, target: target, raw: raw, s: s, rep: hit ? hit.rep : "" }); continue; }
                var bx = null;
                for (j = 0; j < ORDER.length; j++) {
                    if (!LIB[ORDER[j]].part.hasOwnProperty(u)) continue;
                    var list = LIB[ORDER[j]].part[u];
                    bx = bx || box(tf, s);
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
        for (i = 0; i < words.length; i++) if (!words[i].used) singles.push({ tf: words[i].tf, target: "ceiling", raw: words[i].s, s: words[i].s, rep: "" });
        for (var key2 in buckets) {
            var B = buckets[key2], A = [], C = [];
            for (i = 0; i < B.A.length; i++) if (!B.A[i].used) A.push(B.A[i]);
            for (i = 0; i < B.B.length; i++) if (!B.B[i].used) C.push(B.B[i]);
            var rp = pairUp(A, C);
            for (i = 0; i < rp.length; i++) pairs.push({ a: rp[i][0], b: rp[i][1], target: B.target, e: B.e, cut: B.cut });
        }
        return { singles: singles, pairs: pairs };
    }
    var skip = {};
    skip[NAME.small] = skip[NAME.rooms] = skip[NAME.ceiling] = true;

    function findLayer(layers, name) {
        for (var i = 0; i < layers.length; i++) {
            if (layers[i].name === name) return layers[i];
            var sub = findLayer(layers[i].layers, name);
            if (sub) return sub;
        }
        return null;
    }
    var clipById = {};
    function cropped(tf) {   // true if moving it out of its clip group would reveal hidden text
        var p = tf.parent, b = null;
        while (p && p.typename === "GroupItem") {
            var key = "g" + p.uuid, info = p.uuid ? clipById[key] : null;
            if (!info) {
                info = { on: p.clipped, bd: null };
                if (info.on) {
                    for (var j = 0; j < p.pathItems.length && !info.bd; j++) if (p.pathItems[j].clipping) info.bd = p.pathItems[j].geometricBounds;
                    for (j = 0; j < p.compoundPathItems.length && !info.bd; j++) {
                        var c = p.compoundPathItems[j];
                        if (c.pathItems.length && c.pathItems[0].clipping) info.bd = c.geometricBounds;
                    }
                }
                if (p.uuid) clipById[key] = info;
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

    var stats = { bulk: 0, single: 0, failed: 0, cropped: 0 };
    function moveOne(tf, layer) {
        try {
            var lk = tf.locked;
            if (lk) tf.locked = false;
            tf.move(layer, ElementPlacement.PLACEATEND);
            if (lk) tf.locked = true;
            stats.single++;
        } catch (e) { stats.failed++; }
    }
    // One copy + paste for the whole list. Originals are cleared only after the paste is verified.
    function bulkMove(list, layer) {
        var before = doc.textFrames.length, pasted = null, i;
        try {
            doc.selection = null;
            doc.selection = list;
            if (!doc.selection || doc.selection.length !== list.length) return false;
            app.copy();
            doc.selection = null;
            doc.activeLayer = layer;
            app.executeMenuCommand("pasteInPlace");
            pasted = doc.selection;
            var ok = doc.textFrames.length === before + list.length && pasted && pasted.length;
            for (i = 0; ok && i < pasted.length; i++) if (pasted[i].layer.name !== layer.name) ok = false;
            if (!ok) {   // e.g. "Paste Remembers Layers" is on: discard the copies
                if (doc.textFrames.length > before) app.executeMenuCommand("clear");
                return false;
            }
        } catch (e) { return false; }
        // text-only groups paste as groups: lift the text out
        var groups = [];
        for (i = 0; i < pasted.length; i++) if (pasted[i].typename === "GroupItem") groups.push(pasted[i]);
        for (i = 0; i < groups.length; i++) {
            var g = groups[i];
            while (g.textFrames.length) g.textFrames[0].move(layer, ElementPlacement.PLACEATEND);
        }
        doc.selection = null;
        doc.selection = list;
        app.executeMenuCommand("clear");
        if (doc.textFrames.length > before) for (i = 0; i < list.length; i++) { try { list[i].remove(); } catch (e2) {} }
        stats.bulk += list.length;
        return true;
    }

    function add(moves, target, tf) { (moves[target] = moves[target] || []).push(tf); }

    STEP = "starting";
    var oldActive = doc.activeLayer;
    toggleOutline();
    try {
        STEP = "unlocking layers";
        unlockLayers(doc.layers);
        STEP = "reading text";
        var all = allText(), frames = [], i;
        for (i = 0; i < all.length; i++) if (!skip[all[i].layer.name]) frames.push(all[i]);
        STEP = "matching " + frames.length + " texts";
        var found = classify(frames), moves = {};
        for (i = 0; i < found.singles.length; i++) add(moves, found.singles[i].target, found.singles[i].tf);
        for (i = 0; i < found.pairs.length; i++) { add(moves, found.pairs[i].target, found.pairs[i].a.tf); add(moves, found.pairs[i].target, found.pairs[i].b.tf); }
        var matchedAt = secs(), report = "";

        for (var target in moves) {
            STEP = "moving to " + NAME[target];
            var name = NAME[target], layer = findLayer(doc.layers, name);
            if (!layer) { layer = doc.layers.add(); layer.name = name; }
            var bulk = [], list = moves[target];
            for (i = 0; i < list.length; i++) {
                var tf = list[i];
                if (tf.parent === layer) continue;
                if (cropped(tf)) { stats.cropped++; continue; }
                if (tf.editable && !tf.hidden) bulk.push(tf); else moveOne(tf, layer);
            }
            if (bulk.length && !bulkMove(bulk, layer)) for (i = 0; i < bulk.length; i++) moveOne(bulk[i], layer);
            report += " | " + name + ": " + list.length;
        }
    } finally {
        doc.selection = null;
        try { doc.activeLayer = oldActive; } catch (e) {}
        restoreLayers();
        toggleOutline();
    }
    return result("Sorted" + report + " | bulk " + stats.bulk + ", one-by-one " + stats.single + ", failed " + stats.failed +
        ", cropped " + stats.cropped + " | matching " + matchedAt + ", total " + secs());
    }
    try { return main(); }
    catch (err) { return fail("Script error at step '" + STEP + "', line " + err.line + ": " + err.message); }
})();
