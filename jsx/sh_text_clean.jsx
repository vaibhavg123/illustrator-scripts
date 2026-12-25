#target illustrator
// sh_text_clean.jsx - sorts Ceiling Height / Room Names / Dimensions / Small text.
// Room Names, Secondary Room Names, Small, and Ceiling Height libraries are NOT stored here:
// they are read from the panel payload.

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
        LAYER_CEILING: "Ceiling Height",
        LAYER_ROOMS: "Room Names",
        LAYER_ROOMS2: "Room Names 2",   // secondary room names (own layer, own text standards)
        LAYER_DIMS: "Dimensions",
        LAYER_SMALL: "Small",
        DO_CEILING: true,
        DO_ROOMS: true,
        DO_ROOMS2: true,
        DO_DIMS: true,
        DO_SMALL: true,
        DRY_RUN: false,                 // true = only count, change nothing
        SILENT: !!hasPanelBridge,       // true = no final alert when run from panel
        KEEP_CASE: true,                // BED 4 -> BEDROOM 4 (follows the case style of the original)
        MAX_TEXT_LEN: 80,               // longer texts are never labels: skipped before any matching
        PAIR_MAX_GAP_FACTOR: 2.0,       // split labels: max gap = factor x frame size
        PAIR_MAX_DIST_PT: 120,          // max center-to-center distance (in points) for split room/small pairs (0/null = no cap)
        CEILING_PAIR_MAX_DIST_PT: 120,  // max center-to-center distance (in points) for ceiling height + CEILING pairs (0/null = no cap)
        ALLOW_VERTICAL_PAIR: true,      // also pair rotated/vertical or side-by-side split label frames
        JOIN_CEILING_PAIRS: true,       // true = join nearby height + CEILING into one frame on ONE line
        REMOVE_MERGED_CEILING_SECOND_FRAME: true, // true = remove second frame after joining ceiling pair (false = clear text)
        REPLACE_CLG: true,              // true = rename the abbreviation CLG / CLG. to CEILING in ceiling labels (20' CLG. -> 20' CEILING)
        JOIN_SPLIT_PAIRS: true,         // true = join nearby split room/small pair into A1.tf
        KEEP_TWO_LINE_BREAK: true,      // true = join split room/small pair with Illustrator line break "\r" to keep 2 lines
        REMOVE_MERGED_SECOND_FRAME: true, // true = remove B1.tf after joining into A1.tf (false = clear B1.tf text)
        CENTER_ALL_TEXT_AT_END: true,   // true = center-justify text frames at end without moving position
        CENTER_ONLY_SORTED_TEXT: false, // false = all doc.textFrames; true = only frames sorted in this run

        // whole-frame ceiling labels; trailing period and the CLG abbreviation are accepted:
        //   12' CEILING   20' CEILING.   20' CLG.   20' CLG   10'-6" CEILING   12 FT CLG.
        CEILING_PATTERNS: [ /^\d+(\.\d+)?\s*'\s*(-?\s*\d+\s*"?)?\s*(CEILING|CLG)\.?$/i, /^\d+(\.\d+)?\s*FT\.?\s*(CEILING|CLG)\.?$/i ],
        CEILING_HEIGHT: /^\d+(\.\d+)?\s*'$/,
        CEILING_WORD: /^(CEILING|CLG)\.?$/i,

        DIM_PATTERNS: [
            /^\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*'?\s*(-\s*\d+(\s+\d+\/\d+)?\s*"?)?$/i,
            /^\d+\s*'\s*-\s*\d+(\s+\d+\/\d+)?\s*"?$/,
            /^\d+(\.\d+)?\s*(m|mm|cm)?\s*[X\u00D7]\s*\d+(\.\d+)?\s*(m|mm|cm)$/i
        ]
    };

    // ======================= helpers =======================
    function norm(s) {
        return String(s).replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"')
            .replace(/[\r\n\u0003\u2028\u2029\t]+/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    }
    function anyMatch(list, s) {
        for (var i = 0; i < list.length; i++) if (list[i].test(s)) return true;
        return false;
    }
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
    function getLayer(name) {
        var found = findLayer(doc.layers, name);
        if (found) return found;
        var l = doc.layers.add();
        l.name = name;
        return l;
    }
    var LSTATE = [];
    function openLayers(layers) {
        for (var i = 0; i < layers.length; i++) {
            var L = layers[i];
            LSTATE.push([L, L.locked, L.visible]);
            L.locked = false;
            L.visible = true;
            if (L.layers.length) openLayers(L.layers);
        }
    }
    function restoreLayers() {
        for (var i = LSTATE.length - 1; i >= 0; i--) {
            try { LSTATE[i][0].visible = LSTATE[i][2]; LSTATE[i][0].locked = LSTATE[i][1]; } catch (e) {}
        }
    }

    var CLIPCACHE = [];
    function clipBounds(g) {
        var i, j, c, bd = null;
        for (i = 0; i < CLIPCACHE.length; i++) if (CLIPCACHE[i][0] === g) return CLIPCACHE[i][1];
        try {
            for (j = 0; j < g.pathItems.length; j++) { c = g.pathItems[j]; if (c.clipping) { bd = c.geometricBounds; break; } }
            if (!bd) for (j = 0; j < g.compoundPathItems.length; j++) { c = g.compoundPathItems[j]; if (c.pathItems.length && c.pathItems[0].clipping) { bd = c.geometricBounds; break; } }
        } catch (e) {}
        CLIPCACHE.push([g, bd]);
        return bd;
    }
    function clipSafe(it) {
        var p = it.parent, b = null, cb;
        while (p && p.typename === "GroupItem") {
            if (p.clipped) {
                cb = clipBounds(p);
                if (!cb) return false;
                if (!b) b = it.geometricBounds;
                if (b[0] < cb[0] - 0.5 || b[2] > cb[2] + 0.5 || b[1] > cb[1] + 0.5 || b[3] < cb[3] - 0.5) return false;
            }
            p = p.parent;
        }
        return true;
    }
    function moveBatch(arr, layerName) {
        var res = { ok: 0, bad: 0, clipped: 0 };
        if (!arr.length || CFG.DRY_RUN) { res.ok = arr.length; return res; }
        var layer = getLayer(layerName), i, tf;
        for (i = 0; i < arr.length; i++) {
            tf = arr[i];
            try {
                if (tf.typename && !tf.parent) continue;
                if (!clipSafe(tf)) { res.clipped++; continue; }
                tf.move(layer, ElementPlacement.PLACEATEND);
                res.ok++;
            } catch (e) {
                try {
                    var lk = tf.locked;
                    tf.locked = false;
                    tf.move(layer, ElementPlacement.PLACEATEND);
                    tf.locked = lk;
                    res.ok++;
                } catch (e2) { res.bad++; }
            }
        }
        return res;
    }
    function styled(orig, rep) {
        if (!CFG.KEEP_CASE) return rep;
        var letters = orig.replace(/[^A-Za-z]/g, "");
        return (letters.length && orig === orig.toUpperCase()) ? rep.toUpperCase() : rep;
    }
    // CLG / CLG. -> CEILING (case style follows the original: CLG. -> CEILING, clg. -> ceiling, Clg. -> Ceiling)
    function fixCeilingAbbr(str) {
        return String(str).replace(/\bCLG\b\.?/gi, function (m) {
            var letters = m.replace(/[^A-Za-z]/g, "");
            if (letters === letters.toUpperCase()) return "CEILING";
            if (letters === letters.toLowerCase()) return "ceiling";
            return "Ceiling";
        });
    }
    // rename CLG in one frame (raw = its current text, or null to read it)
    function renameCeilingFrame(tf, raw) {
        if (!CFG.REPLACE_CLG || CFG.DRY_RUN) return false;
        try {
            var cur = (raw === null || raw === undefined) ? tf.contents : raw;
            var nw = fixCeilingAbbr(cur);
            if (nw !== cur) {
                tf.contents = nw;
                repState.count++;
                log.push(norm(cur) + " -> " + norm(nw) + " [Ceiling]");
                return true;
            }
        } catch (eClg) {}
        return false;
    }
    function joinTwoLines(partA, partB) {
        var sep = CFG.KEEP_TWO_LINE_BREAK ? "\r" : " ";
        return partA + sep + partB;
    }
    function buildPartMap(entries) {
        var pMap = {};
        for (var idx = 0; idx < entries.length; idx++) {
            var wc = entries[idx].words.length;
            for (var cut = 1; cut < wc; cut++) {
                var pa = entries[idx].words.slice(0, cut).join(" ");
                var pb = entries[idx].words.slice(cut).join(" ");
                (pMap[pa] = pMap[pa] || []).push({ ei: idx, cut: cut, role: "A" });
                (pMap[pb] = pMap[pb] || []).push({ ei: idx, cut: cut, role: "B" });
            }
        }
        return pMap;
    }
    function centerTextFrames(targets) {
        var count = 0, i, tf, oldPos, wasLocked;
        if (CFG.DRY_RUN) {
            for (i = 0; i < targets.length; i++) {
                if (targets[i] && targets[i].typename === "TextFrame" && targets[i].parent) count++;
            }
            return count;
        }
        for (i = 0; i < targets.length; i++) {
            tf = targets[i];
            try {
                if (!tf || tf.typename !== "TextFrame" || !tf.parent) continue;
                wasLocked = tf.locked;
                if (wasLocked) tf.locked = false;
                oldPos = tf.position;
                tf.textRange.justification = Justification.CENTER;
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

    // ======================= libraries: ONLY from the panel payload =======================
    // The panel (layer_organizer.html) sends { libraries: { rooms, rooms2, small, ceiling } }.
    // One entry per line:   Find = Replace   (rename + sort)    or    Find   (sort only).   '#' = comment.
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
        return out;
    }

    var PAYLOAD = readPayload();
    // layer names follow the panel (so Apply Standards / Align Vertical use the very same names)
    (function () {
        var st = PAYLOAD && PAYLOAD.standards ? PAYLOAD.standards : null;
        if (!st) return;
        function nm(o) { return (o && o.layerName) ? String(o.layerName) : null; }
        if (nm(st.rooms)) CFG.LAYER_ROOMS = nm(st.rooms);
        if (nm(st.rooms2)) CFG.LAYER_ROOMS2 = nm(st.rooms2);
        if (nm(st.dimensions)) CFG.LAYER_DIMS = nm(st.dimensions);
        if (nm(st.ceiling)) CFG.LAYER_CEILING = nm(st.ceiling);
        if (nm(st.small)) CFG.LAYER_SMALL = nm(st.small);
    })();
    var LIBS = (PAYLOAD && PAYLOAD.libraries) ? PAYLOAD.libraries : null;
    var libWarn = LIBS ? "" : "No libraries received from the panel - Room Names, Small, and Ceiling library matching skipped (press Clean Texts in the panel).";

    var lib = [], libSrc = "(rooms off)", map = {}, partMap = {};
    if (CFG.DO_ROOMS) {
        lib = LIBS ? parseLib(libLines(LIBS.rooms)) : [];
        libSrc = LIBS ? "panel: Room Names box" : "(none from panel)";
        for (var rIdx = 0; rIdx < lib.length; rIdx++) map[lib[rIdx].find] = lib[rIdx];
        partMap = buildPartMap(lib);
    }
    var lib2 = [], map2 = {}, partMap2 = {}, rooms2Src = "(secondary rooms off)";
    if (CFG.DO_ROOMS2) {
        lib2 = LIBS ? parseLib(libLines(LIBS.rooms2)) : [];
        rooms2Src = LIBS ? "panel: Secondary Room Names box" : "(none from panel)";
        for (var r2Idx = 0; r2Idx < lib2.length; r2Idx++) map2[lib2[r2Idx].find] = lib2[r2Idx];
        partMap2 = buildPartMap(lib2);
    }
    var smallLib = [], smallSrc = "(small off)", smallMap = {}, smallPartMap = {};
    if (CFG.DO_SMALL) {
        smallLib = LIBS ? parseLib(libLines(LIBS.small)) : [];
        smallSrc = LIBS ? "panel: Small box" : "(none from panel)";
        for (var sIdx = 0; sIdx < smallLib.length; sIdx++) smallMap[smallLib[sIdx].find] = smallLib[sIdx];
        smallPartMap = buildPartMap(smallLib);
    }
    var ceilLib = [], ceilSrc = "(ceiling off)", ceilMap = {}, ceilPartMap = {};
    if (CFG.DO_CEILING) {
        ceilLib = LIBS ? parseLib(libLines(LIBS.ceiling)) : [];
        ceilSrc = LIBS ? "panel: Ceiling Height box" : "(none from panel)";
        for (var cIdx = 0; cIdx < ceilLib.length; cIdx++) ceilMap[ceilLib[cIdx].find] = ceilLib[cIdx];
        ceilPartMap = buildPartMap(ceilLib);
    }

    // ======================= split-label pairing (spatial grid) =======================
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
    function boxOf(tf, s, u) {
        var b = tf.geometricBounds;
        return { tf: tf, s: s, u: u, l: b[0], t: b[1], r: b[2], b: b[3], used: false };
    }
    function resolveSplitBuckets(buckets, entries, targetHits, repCounter, joinCounter, tagSuffix, maxDistPt) {
        var splitCount = 0, bkey;
        for (bkey in buckets) {
            var B = buckets[bkey], E = entries[B.ei], Au = [], Bl = [], z;
            for (z = 0; z < B.A.length; z++) if (!B.A[z].used) Au.push(B.A[z]);
            for (z = 0; z < B.B.length; z++) if (!B.B[z].used) Bl.push(B.B[z]);
            var rp = pairUp(Au, Bl, maxDistPt);
            for (z = 0; z < rp.length; z++) {
                var A1 = rp[z][0], B1 = rp[z][1];
                if (A1.tf === B1.tf) continue;
                splitCount++;

                if (CFG.JOIN_SPLIT_PAIRS) {
                    targetHits.push(A1.tf);
                    if (!CFG.DRY_RUN) {
                        try {
                            if (E.rep) {
                                var styledRep = styled(A1.s + " " + B1.s, E.rep);
                                var rw = styledRep.split(/\s+/);
                                if (CFG.KEEP_TWO_LINE_BREAK && rw.length >= 2) {
                                    A1.tf.contents = joinTwoLines(rw.slice(0, B.cut).join(" "), rw.slice(B.cut).join(" "));
                                } else {
                                    A1.tf.contents = styledRep;
                                }
                                repCounter.count++;
                                log.push(A1.s + " + " + B1.s + " -> " + norm(A1.tf.contents) + (tagSuffix || ""));
                            } else {
                                A1.tf.contents = joinTwoLines(A1.s, B1.s);
                                joinCounter.count++;
                                log.push(A1.s + " + " + B1.s + " [joined 2-line]" + (tagSuffix || ""));
                            }

                            if (CFG.REMOVE_MERGED_SECOND_FRAME) {
                                try { B1.tf.remove(); } catch (eRm) { B1.tf.contents = ""; }
                            } else {
                                B1.tf.contents = "";
                            }
                        } catch (eJoin) {
                            targetHits.push(B1.tf);
                        }
                    }
                } else {
                    targetHits.push(A1.tf);
                    targetHits.push(B1.tf);
                    if (E.rep && !CFG.DRY_RUN) {
                        var rw2 = E.rep.split(/\s+/), full = A1.s + " " + B1.s;
                        try {
                            if (rw2.length === E.words.length) {
                                A1.tf.contents = styled(A1.s, rw2.slice(0, B.cut).join(" "));
                                B1.tf.contents = styled(B1.s, rw2.slice(B.cut).join(" "));
                            } else {
                                A1.tf.contents = styled(A1.s, E.rep);
                                B1.tf.contents = "";
                            }
                            repCounter.count++;
                            log.push(full + " -> " + styled(full, E.rep) + (tagSuffix || ""));
                        } catch (eRep) {}
                    }
                }
            }
        }
        return splitCount;
    }

    // ======================= single pass over all text =======================
    var T1 = new Date().getTime();
    openLayers(doc.layers);
    var frames = doc.textFrames, n = frames.length, i;
    var ceilHits = [], roomHits = [], roomHits2 = [], dimHits = [], smallHits = [];
    var words = [], heights = [], buckets = {}, buckets2 = {}, smallBuckets = {}, ceilBuckets = {};
    var repState = { count: 0 }, joinState = { count: 0 }, log = [];
    var nCeil1 = 0, nCeilLib = 0, nCeilSplit = 0, nRoom1 = 0, nRoom2 = 0, nSplit2 = 0, nDim = 0, nSmall1 = 0, nSplit = 0, nSmallSplit = 0, nPairs = 0;

    for (i = 0; i < n; i++) {
        var tf = frames[i];
        try {
            var s = tf.contents;
            if (!s || s.length > CFG.MAX_TEXT_LEN) continue;
            var raw = s;
            s = norm(s);
            if (s === "") continue;
            var u = s.toUpperCase(), e1, e2, es, ec;

            if (CFG.DO_SMALL && (es = smallMap[u])) {
                smallHits.push(tf);
                nSmall1++;
                if (es.rep && !CFG.DRY_RUN) {
                    var nss = styled(s, es.rep);
                    tf.contents = nss;
                    repState.count++;
                    log.push(s + " -> " + nss + " [Small]");
                }
                continue;
            }
            if (CFG.DO_ROOMS && (e1 = map[u])) {
                roomHits.push(tf);
                nRoom1++;
                if (e1.rep && !CFG.DRY_RUN) {
                    var ns = styled(s, e1.rep);
                    tf.contents = ns;
                    repState.count++;
                    log.push(s + " -> " + ns);
                }
                continue;
            }
            if (CFG.DO_ROOMS2 && (e2 = map2[u])) {
                roomHits2.push(tf);
                nRoom2++;
                if (e2.rep && !CFG.DRY_RUN) {
                    var ns2 = styled(s, e2.rep);
                    tf.contents = ns2;
                    repState.count++;
                    log.push(s + " -> " + ns2 + " [Room Names 2]");
                }
                continue;
            }
            if (CFG.DO_CEILING) {
                if ((ec = ceilMap[u])) {
                    ceilHits.push(tf);
                    nCeilLib++;
                    if (ec.rep && !CFG.DRY_RUN) {
                        var nsc = styled(s, ec.rep);
                        tf.contents = nsc;
                        repState.count++;
                        log.push(s + " -> " + nsc + " [Ceiling]");
                    } else {
                        renameCeilingFrame(tf, raw);
                    }
                    continue;
                }
                if (anyMatch(CFG.CEILING_PATTERNS, s)) {
                    ceilHits.push(tf);
                    nCeil1++;
                    renameCeilingFrame(tf, raw);          // 20' CLG. -> 20' CEILING   (20' CEILING. is only moved)
                    continue;
                }
                if (CFG.CEILING_WORD.test(s)) { words.push(boxOf(tf, s, u)); continue; }
                if (CFG.CEILING_HEIGHT.test(s)) { heights.push(boxOf(tf, s, u)); continue; }
            }
            if (CFG.DO_DIMS && anyMatch(CFG.DIM_PATTERNS, s)) { dimHits.push(tf); nDim++; continue; }

            var spl = CFG.DO_SMALL ? smallPartMap[u] : null;
            if (spl) {
                var sbx = boxOf(tf, s, u), sq, spe, sbk;
                for (sq = 0; sq < spl.length; sq++) {
                    spe = spl[sq];
                    sbk = spe.ei + ":" + spe.cut;
                    if (!smallBuckets[sbk]) smallBuckets[sbk] = { ei: spe.ei, cut: spe.cut, A: [], B: [] };
                    smallBuckets[sbk][spe.role].push(sbx);
                }
            }
            var pl2 = CFG.DO_ROOMS2 ? partMap2[u] : null;
            if (pl2) {
                var bx2 = boxOf(tf, s, u), q2, pe2, bk2;
                for (q2 = 0; q2 < pl2.length; q2++) {
                    pe2 = pl2[q2];
                    bk2 = pe2.ei + ":" + pe2.cut;
                    if (!buckets2[bk2]) buckets2[bk2] = { ei: pe2.ei, cut: pe2.cut, A: [], B: [] };
                    buckets2[bk2][pe2.role].push(bx2);
                }
            }
            var pl = CFG.DO_ROOMS ? partMap[u] : null;
            if (pl) {
                var bx = boxOf(tf, s, u), q, pe, bk;
                for (q = 0; q < pl.length; q++) {
                    pe = pl[q];
                    bk = pe.ei + ":" + pe.cut;
                    if (!buckets[bk]) buckets[bk] = { ei: pe.ei, cut: pe.cut, A: [], B: [] };
                    buckets[bk][pe.role].push(bx);
                }
            }
            var cpl = CFG.DO_CEILING ? ceilPartMap[u] : null;
            if (cpl) {
                var cbx = boxOf(tf, s, u), cq, cpe, cbk;
                for (cq = 0; cq < cpl.length; cq++) {
                    cpe = cpl[cq];
                    cbk = cpe.ei + ":" + cpe.cut;
                    if (!ceilBuckets[cbk]) ceilBuckets[cbk] = { ei: cpe.ei, cut: cpe.cut, A: [], B: [] };
                    ceilBuckets[cbk][cpe.role].push(cbx);
                }
            }
        } catch (eFrame) {}
    }
    var T2 = new Date().getTime();

    // ---- ceiling pairs
    var k2, unpairedHeights = 0;
    if (words.length || heights.length) {
        var cp = pairUp(heights, words, CFG.CEILING_PAIR_MAX_DIST_PT);
        for (k2 = 0; k2 < cp.length; k2++) {
            var hBox = cp[k2][0], wBox = cp[k2][1];
            if (hBox.tf === wBox.tf) continue;
            ceilHits.push(hBox.tf);
            nPairs++;
            if (CFG.JOIN_CEILING_PAIRS) {
                if (!CFG.DRY_RUN) {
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
                        ceilHits.push(wBox.tf);
                    }
                }
            } else {
                ceilHits.push(wBox.tf);
                renameCeilingFrame(wBox.tf, null);
            }
        }
        for (k2 = 0; k2 < words.length; k2++) {
            if (!words[k2].used) {
                ceilHits.push(words[k2].tf);
                renameCeilingFrame(words[k2].tf, null);        // lone "CLG." -> "CEILING"
            }
        }
        for (k2 = 0; k2 < heights.length; k2++) {
            if (!heights[k2].used) unpairedHeights++;
        }
    }

    // ---- small, rooms & ceiling library split pairs
    nSmallSplit = resolveSplitBuckets(smallBuckets, smallLib, smallHits, repState, joinState, " [Small]", CFG.PAIR_MAX_DIST_PT);
    nSplit = resolveSplitBuckets(buckets, lib, roomHits, repState, joinState, "", CFG.PAIR_MAX_DIST_PT);
    nSplit2 = resolveSplitBuckets(buckets2, lib2, roomHits2, repState, joinState, " [Room Names 2]", CFG.PAIR_MAX_DIST_PT);
    nCeilSplit = resolveSplitBuckets(ceilBuckets, ceilLib, ceilHits, repState, joinState, " [Ceiling]", CFG.PAIR_MAX_DIST_PT);
    var T3 = new Date().getTime();

    // ---- move everything, one batch per layer
    var rC = moveBatch(ceilHits, CFG.LAYER_CEILING);
    var rR = moveBatch(roomHits, CFG.LAYER_ROOMS);
    var rR2 = moveBatch(roomHits2, CFG.LAYER_ROOMS2);
    var rD = moveBatch(dimHits, CFG.LAYER_DIMS);
    var rS = moveBatch(smallHits, CFG.LAYER_SMALL);
    var T4 = new Date().getTime();
    restoreLayers();

    // ---- end step: align text to CENTER without changing position
    var centeredCount = 0;
    if (CFG.CENTER_ALL_TEXT_AT_END) {
        openLayers(doc.layers);
        var centerTargets = [];
        if (CFG.CENTER_ONLY_SORTED_TEXT) {
            centerTargets = centerTargets.concat(ceilHits, roomHits, roomHits2, dimHits, smallHits);
        } else {
            for (i = 0; i < doc.textFrames.length; i++) centerTargets.push(doc.textFrames[i]);
        }
        centeredCount = centerTextFrames(centerTargets);
        restoreLayers();
    }
    var T5 = new Date().getTime();

    function line(label, r, layer, extra) {
        return label + ": " + r.ok + " -> \"" + layer + "\"" +
            (extra ? " (" + extra + ")" : "") +
            (r.bad ? "  [failed " + r.bad + "]" : "") +
            (r.clipped ? "  [skipped " + r.clipped + " cropped by a clip]" : "");
    }

    var totalMoved = rC.ok + rR.ok + rR2.ok + rD.ok + rS.ok;
    var shortSummary = (CFG.DRY_RUN ? "[Dry Run] " : "") +
        "Scanned " + n + " frames, sorted " + totalMoved + " across layers" +
        (joinState.count || repState.count ? " (joined " + joinState.count + ", renamed " + repState.count + ")" : "") +
        " in " + ((T5 - T0) / 1000).toFixed(2) + "s.";

    var msg = [];
    msg.push((CFG.DRY_RUN ? "DRY RUN - nothing changed\n" : "") + "Text frames scanned: " + n);
    if (libWarn) msg.push("WARNING: " + libWarn);
    if (CFG.DO_CEILING) msg.push(line("Ceiling height", rC, CFG.LAYER_CEILING, nCeil1 + " pattern, " + nCeilLib + " lib, " + nCeilSplit + " lib split, " + nPairs + " joined 1-line pair(s), " + (words.length - nPairs) + " lone CEILING word(s), " + unpairedHeights + " unpaired height(s)") + "\n  Ceiling lib: " + ceilSrc + " (" + ceilLib.length + " entries)");
    if (CFG.DO_ROOMS) msg.push(line("Room names", rR, CFG.LAYER_ROOMS, nRoom1 + " whole + " + nSplit + " split pair(s)") + "\n  Library: " + libSrc + " (" + lib.length + " entries)");
    if (CFG.DO_ROOMS2) msg.push(line("Secondary room names", rR2, CFG.LAYER_ROOMS2, nRoom2 + " whole + " + nSplit2 + " split pair(s)") + "\n  Library: " + rooms2Src + " (" + lib2.length + " entries)");
    if (CFG.DO_DIMS) msg.push(line("Dimensions", rD, CFG.LAYER_DIMS));
    if (CFG.DO_SMALL) msg.push(line("Small labels", rS, CFG.LAYER_SMALL, nSmall1 + " whole + " + nSmallSplit + " split pair(s)") + "\n  Small lib: " + smallSrc + " (" + smallLib.length + " entries)");
    if (joinState.count > 0 || repState.count > 0 || log.length > 0) {
        msg.push("Joined: " + joinState.count + " | Renamed: " + repState.count + (log.length ? "\n  " + log.slice(0, 15).join("\n  ") + (log.length > 15 ? "\n  ..." : "") : ""));
    }
    if (CFG.CENTER_ALL_TEXT_AT_END) {
        msg.push("Centered (position preserved): " + centeredCount + (CFG.CENTER_ONLY_SORTED_TEXT ? " (sorted only)" : " (all text frames)"));
    }
    msg.push("Time: " + ((T5 - T0) / 1000).toFixed(2) + " s   (scan " + ((T2 - T1) / 1000).toFixed(2) + "  pair " + ((T3 - T2) / 1000).toFixed(2) + "  move " + ((T4 - T3) / 1000).toFixed(2) + "  center " + ((T5 - T4) / 1000).toFixed(2) + ")");

    var fullReport = msg.join("\n");
    $.writeln(fullReport);
    if (!CFG.SILENT && typeof alert === "function") alert(msg.join("\n\n"));

    var logItems = [shortSummary].concat(msg);
    var jsonParts = [];
    for (var li = 0; li < logItems.length; li++) {
        jsonParts.push('"' + jsonEscape(logItems[li]) + '"');
    }

    return '{"ok":true,"message":"' + jsonEscape(shortSummary) + '","summary":"' + jsonEscape(shortSummary) + '","log":[' + jsonParts.join(",") + ']}';
})();
