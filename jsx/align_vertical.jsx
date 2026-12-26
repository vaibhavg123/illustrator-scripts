#target illustrator

(function () {
    var DEFAULT_SPACING = 0;
    var DEFAULT_RADIUS = 60;     // pt, max gap between a room name and its nearby texts
    var MAX_LOG_SETS = 40;

    // Room names = primary + secondary room layers. The panel sends the list as payload.roomLayerNames;
    // this default is used when the script runs without it.
    var ROOM_LAYERS_DEFAULT = ["Room Names", "Room Names 2"];
    var DIM_LAYER = "Dimensions";
    var CEIL_LAYER = "Ceiling Height";

    function trimStr(v) {
        return String(v === undefined || v === null ? "" : v).replace(/^\s+|\s+$/g, "");
    }

    function normName(s) {
        return trimStr(s).toLowerCase().replace(/\s+/g, " ");
    }

    function jsonEscape(str) {
        return String(str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n");
    }

    function parseJsonSafe(raw) {
        if (!raw) return null;
        if (typeof raw === "object") return raw;
        if (typeof raw === "string") {
            var s = trimStr(raw);
            if (!s) return null;
            try {
                if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
                    return JSON.parse(s);
                }
            } catch (e1) {}
            try {
                return eval("(" + s + ")");
            } catch (e2) {}
        }
        return null;
    }

    function sendPanelResponse(isOk, message, logLines) {
        var lines = (logLines && logLines.length) ? logLines : [message];
        var payloadObj = { ok: !!isOk, message: message, summary: message, log: lines };

        if (typeof JSON !== "undefined" && typeof JSON.stringify === "function") {
            return JSON.stringify(payloadObj);
        }

        var escapedLines = [];
        for (var i = 0; i < lines.length; i++) {
            escapedLines.push('"' + jsonEscape(lines[i]) + '"');
        }
        return '{"ok":' + (isOk ? "true" : "false") +
            ',"message":"' + jsonEscape(message) + '"' +
            ',"summary":"' + jsonEscape(message) + '"' +
            ',"log":[' + escapedLines.join(",") + ']}';
    }

    // ---------- payload / numeric inputs ----------
    function getPayloadObjects() {
        var out = [];
        var names = ["VG_PAYLOAD", "panelPayload", "vgPayload", "scriptPayload", "payload", "inputPayload"];
        for (var i = 0; i < names.length; i++) {
            var obj = null;
            try {
                if (typeof $.global !== "undefined" && typeof $.global[names[i]] !== "undefined") {
                    obj = parseJsonSafe($.global[names[i]]);
                }
            } catch (e1) {}
            if (!obj) {
                try { obj = parseJsonSafe(eval(names[i])); } catch (e2) {}
            }
            if (obj && typeof obj === "object") out.push(obj);
        }
        return out;
    }

    function extractNumber(keys, globalKeys, def, mustBePositive, label) {
        var candidates = [];
        var objs = getPayloadObjects();

        for (var o = 0; o < objs.length; o++) {
            for (var k = 0; k < keys.length; k++) {
                if (typeof objs[o][keys[k]] !== "undefined") candidates.push(objs[o][keys[k]]);
                if (objs[o].align && typeof objs[o].align === "object" && typeof objs[o].align[keys[k]] !== "undefined") {
                    candidates.push(objs[o].align[keys[k]]);
                }
            }
        }

        for (var g = 0; g < globalKeys.length; g++) {
            try {
                if (typeof $.global !== "undefined" && typeof $.global[globalKeys[g]] !== "undefined") {
                    candidates.push($.global[globalKeys[g]]);
                }
            } catch (e1) {}
            try {
                var gv = eval(globalKeys[g]);
                if (typeof gv !== "undefined") candidates.push(gv);
            } catch (e2) {}
        }

        for (var c = 0; c < candidates.length; c++) {
            var v = candidates[c];
            if (v === null || typeof v === "undefined") continue;
            var str = trimStr(v);
            if (!str || str === "-" || str === ".") continue;
            var num = Number(str);
            if (isNaN(num) || !isFinite(num)) continue;
            if (mustBePositive && num <= 0) continue;
            return { value: num, source: label + " (" + num + "pt)" };
        }
        return { value: def, source: "Default (" + def + "pt)" };
    }

    // Names of the layers that count as room names (primary + secondary), from the panel payload.
    function hasName(list, nm) {
        var t = normName(nm);
        for (var i = 0; i < list.length; i++) {
            if (normName(list[i]) === t) return true;
        }
        return false;
    }

    function getRoomLayerNames() {
        var found = [];
        var objs = getPayloadObjects();
        for (var o = 0; o < objs.length && found.length === 0; o++) {
            var arr = objs[o].roomLayerNames;
            if ((!arr || !arr.length) && objs[o].align && typeof objs[o].align === "object") {
                arr = objs[o].align.roomLayerNames;
            }
            if (arr && arr.length) {
                for (var i = 0; i < arr.length; i++) {
                    var nm = trimStr(arr[i]);
                    if (nm && !hasName(found, nm)) found.push(nm);
                }
            }
        }
        if (found.length === 0) return ROOM_LAYERS_DEFAULT.slice(0);
        return found;
    }

    function getRotateConfig() {
        var enabled = false;
        var dir = "cw";
        var objs = getPayloadObjects();
        for (var o = 0; o < objs.length; o++) {
            var src = (objs[o].align && typeof objs[o].align === "object") ? objs[o].align : objs[o];
            if (typeof src.rotateEnabled !== "undefined") {
                enabled = !!src.rotateEnabled;
                if (src.rotateDir) dir = normName(src.rotateDir) === "ccw" ? "ccw" : "cw";
                break;
            }
        }
        return {
            enabled: enabled,
            dir: dir,
            angle: dir === "ccw" ? 90 : -90, // Illustrator rotate(): positive = CCW, negative = CW
            label: enabled ? (dir === "ccw" ? "Anticlockwise (90°)" : "Clockwise (90°)") : "Off"
        };
    }

    function isHorizontalItem(item) {
        try {
            var m = item.matrix;
            if (!m && item.typename === "GroupItem" && item.textFrames && item.textFrames.length > 0) {
                m = item.textFrames[0].matrix;
            }
            if (m) {
                var deg = Math.atan2(m.mValueB, m.mValueA) * 180 / Math.PI;
                var absDeg = Math.abs(deg);
                return (absDeg <= 15 || Math.abs(absDeg - 180) <= 15);
            }
        } catch (e) {}
        return false;
    }

    // ---------- layers ----------
    function findLayers(layers, name, out) {
        var target = normName(name);
        for (var i = 0; i < layers.length; i++) {
            if (normName(layers[i].name) === target) out.push(layers[i]);
            if (layers[i].layers && layers[i].layers.length) {
                findLayers(layers[i].layers, name, out);
            }
        }
        return out;
    }

    // All layers matching any of the names. A layer that sits inside another matched layer is dropped,
    // because collecting the outer layer already walks its sublayers (no item is counted twice).
    function findRoomLayers(layers, names) {
        var all = [], n, i, j;
        for (n = 0; n < names.length; n++) findLayers(layers, names[n], all);

        var keep = [];
        for (i = 0; i < all.length; i++) {
            var inside = false;
            var p = null;
            try { p = all[i].parent; } catch (eP) {}
            while (p && p.typename === "Layer" && !inside) {
                for (j = 0; j < all.length; j++) {
                    if (j !== i && normName(all[j].name) === normName(p.name)) { inside = true; break; }
                }
                try { p = p.parent; } catch (eP2) { p = null; }
            }
            if (!inside) keep.push(all[i]);
        }
        return keep;
    }

    var LSTATE = [];
    function unlockAllLayers(layers) {
        for (var i = 0; i < layers.length; i++) {
            var L = layers[i];
            try {
                LSTATE.push([L, L.locked]);
                L.locked = false;
            } catch (e) {}
            if (L.layers && L.layers.length) unlockAllLayers(L.layers);
        }
    }

    var ISTATE = [];
    function restoreAll() {
        for (var i = ISTATE.length - 1; i >= 0; i--) {
            try { ISTATE[i][0].locked = ISTATE[i][1]; } catch (e) {}
        }
        for (var j = LSTATE.length - 1; j >= 0; j--) {
            try { LSTATE[j][0].locked = LSTATE[j][1]; } catch (e2) {}
        }
    }

    function boundsOk(b) {
        if (!b || b.length < 4) return false;
        for (var i = 0; i < 4; i++) {
            if (typeof b[i] !== "number" || isNaN(b[i]) || !isFinite(b[i])) return false;
        }
        return (b[2] - b[0]) > 0 || (b[1] - b[3]) > 0;
    }

    function itemLabel(item, idx) {
        try {
            if (item.typename === "TextFrame") {
                var t = trimStr(String(item.contents).replace(/[\r\n]+/g, " "));
                if (t) return t.length > 24 ? t.substring(0, 24) + "..." : t;
            }
        } catch (e) {}
        return "item #" + (idx + 1);
    }

    // Collects top-level items (text frames, or groups / outlined text) of a layer and its sublayers.
    function collectItems(layer, kind, out) {
        if (!layer) return;
        var visible = true;
        try { visible = layer.visible; } catch (e0) {}
        if (visible) {
            var pis = layer.pageItems;
            for (var i = 0; i < pis.length; i++) {
                var it = pis[i];
                try {
                    var par = it.parent;
                    if (!par || par.typename !== "Layer" || par.name !== layer.name) continue;
                    if (it.hidden) continue;
                    if (it.guides || it.clipping) continue;
                    if (it.locked) {
                        ISTATE.push([it, true]);
                        it.locked = false;
                    }
                    var b = it.visibleBounds;
                    if (!boundsOk(b)) continue;
                    out.push({
                        item: it,
                        kind: kind,
                        left: b[0], top: b[1], right: b[2], bottom: b[3],
                        cx: (b[0] + b[2]) / 2,
                        cy: (b[1] + b[3]) / 2
                    });
                } catch (e1) {}
            }
        }
        if (layer.layers && layer.layers.length) {
            for (var j = 0; j < layer.layers.length; j++) {
                collectItems(layer.layers[j], kind, out);
            }
        }
    }

    function collectFromLayers(layerList, kind) {
        var out = [];
        for (var i = 0; i < layerList.length; i++) collectItems(layerList[i], kind, out);
        return out;
    }

    // Distance between two bounding boxes (0 if they overlap).
    function gapDistance(a, b) {
        var gx = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
        var gy = Math.max(0, Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top));
        return Math.sqrt(gx * gx + gy * gy);
    }

    function centerDistance(a, b) {
        var dx = a.cx - b.cx;
        var dy = a.cy - b.cy;
        return Math.sqrt(dx * dx + dy * dy);
    }

    function run() {
        if (app.documents.length === 0) {
            var noDocMsg = "No active Illustrator document open.";
            return sendPanelResponse(false, noDocMsg, [noDocMsg, "Open a document first."]);
        }

        var doc = app.activeDocument;
        var T0 = new Date().getTime();

        var spInfo = extractNumber(
            ["verticalSpacingPt", "spacingPt", "panelInput", "spacing"],
            ["verticalSpacingPt", "spacingPt", "panelInput", "alignSpacing"],
            DEFAULT_SPACING, false, "Vertical Spacing Input"
        );
        var rdInfo = extractNumber(
            ["nearbyRadiusPt"], ["nearbyRadiusPt"],
            DEFAULT_RADIUS, true, "Search Radius Input"
        );
        var spacing = spInfo.value;
        var radius = rdInfo.value;
        var rotCfg = getRotateConfig();

        var roomNames = getRoomLayerNames();
        var roomLayers = findRoomLayers(doc.layers, roomNames);
        var roomNamesLabel = "\"" + roomNames.join("\", \"") + "\"";
        if (roomLayers.length === 0) {
            var skipMsg = "Room layer(s) " + roomNamesLabel + " not found - skipped.";
            return sendPanelResponse(false, skipMsg, [skipMsg]);
        }

        var dimLayers = findLayers(doc.layers, DIM_LAYER, []);
        var ceilLayers = findLayers(doc.layers, CEIL_LAYER, []);

        unlockAllLayers(doc.layers);

        // Primary and secondary room names are collected into ONE list: both are "room names".
        var rooms = [];
        var roomCounts = [];
        for (var rl = 0; rl < roomLayers.length; rl++) {
            var before = rooms.length;
            collectItems(roomLayers[rl], "room", rooms);
            roomCounts.push(roomLayers[rl].name + ": " + (rooms.length - before));
        }
        if (rooms.length === 0) {
            var emptyMsg = "No items found on room layer(s) " + roomNamesLabel + " - skipped.";
            return sendPanelResponse(false, emptyMsg, [emptyMsg]);
        }

        var cands = collectFromLayers(dimLayers, "dim").concat(collectFromLayers(ceilLayers, "ceil"));

        // Prepare one slot per room
        var sets = [];
        for (var r = 0; r < rooms.length; r++) {
            sets.push({ room: rooms[r], idx: r, dim: null, dimD: 0, ceil: null, ceilD: 0 });
        }

        // Each candidate belongs to its nearest room (within radius)
        for (var c = 0; c < cands.length; c++) {
            var cand = cands[c];
            var best = -1, bestD = 0, bestCD = 0;
            for (var k = 0; k < rooms.length; k++) {
                var d = gapDistance(cand, rooms[k]);
                if (d > radius) continue;
                var cd = centerDistance(cand, rooms[k]);
                if (best === -1 || d < bestD || (d === bestD && cd < bestCD)) {
                    best = k; bestD = d; bestCD = cd;
                }
            }
            if (best === -1) continue;

            var st = sets[best];
            if (cand.kind === "dim") {
                if (!st.dim || bestD < st.dimD) { st.dim = cand; st.dimD = bestD; }
            } else {
                if (!st.ceil || bestD < st.ceilD) { st.ceil = cand; st.ceilD = bestD; }
            }
        }

        var setsAligned = 0;
        var itemsMoved = 0;
        var roomsRotatedOnly = 0;
        var roomsSkipped = 0;
        var logLines = [];

        for (var s = 0; s < sets.length; s++) {
            var set = sets[s];
            var members = [set.room];
            var parts = ["room"];
            if (set.dim) { members.push(set.dim); parts.push("dimensions"); }
            if (set.ceil) { members.push(set.ceil); parts.push("ceiling"); }

            // Standalone Room Name (no nearby Dimension or Ceiling)
            if (members.length < 2) {
                if (rotCfg.enabled && !isHorizontalItem(set.room.item)) {
                    try {
                        set.room.item.rotate(
                            rotCfg.angle,
                            true,  // changePositions
                            true,  // changeFillPatterns
                            true,  // changeFillGradients
                            true,  // changeStrokePattern
                            Transformation.CENTER
                        );
                        roomsRotatedOnly++;
                        if (logLines.length < MAX_LOG_SETS) {
                            logLines.push("\"" + itemLabel(set.room.item, set.idx) + "\": rotated only (no nearby dim/ceiling)");
                        }
                    } catch (eRotOnly) {
                        roomsSkipped++;
                    }
                } else {
                    roomsSkipped++;
                }
                continue;
            }

            // 1. Rotate each non-horizontal text in the set first if checked
            if (rotCfg.enabled) {
                for (var rIdx = 0; rIdx < members.length; rIdx++) {
                    if (isHorizontalItem(members[rIdx].item)) continue;
                    try {
                        members[rIdx].item.rotate(
                            rotCfg.angle,
                            true,  // changePositions
                            true,  // changeFillPatterns
                            true,  // changeFillGradients
                            true,  // changeStrokePattern
                            Transformation.CENTER
                        );
                    } catch (eRot) {}
                }
            }

            // 2. Refresh bounds after rotation so center-align & stacking use updated geometry
            var stackTopY = null;
            var anchorX = set.room.cx;
            for (var q = 0; q < members.length; q++) {
                var rb = members[q].item.visibleBounds;
                if (boundsOk(rb)) {
                    if (stackTopY === null || rb[1] > stackTopY) stackTopY = rb[1];
                    if (q === 0) anchorX = (rb[0] + rb[2]) / 2;
                }
            }
            if (stackTopY === null) stackTopY = members[0].top;

            // 3. Center-align horizontally and stack vertically (Room Names > Dimensions > Ceiling Height)
            var currentBottomY = null;
            var movedInSet = 0;

            for (var m = 0; m < members.length; m++) {
                var obj = members[m];
                var bb = obj.item.visibleBounds;
                var centerX = (bb[0] + bb[2]) / 2;
                var shiftX = anchorX - centerX;
                var shiftY = 0;

                if (m === 0) {
                    shiftY = stackTopY - bb[1];
                } else {
                    shiftY = (currentBottomY - spacing) - bb[1];
                }

                if (isFinite(shiftX) && isFinite(shiftY)) {
                    try {
                        obj.item.translate(shiftX, shiftY);
                        movedInSet++;
                    } catch (eT) {}
                }

                var nb = obj.item.visibleBounds;
                currentBottomY = (nb && nb.length >= 4 && isFinite(nb[3])) ? nb[3] : bb[3];
            }

            setsAligned++;
            itemsMoved += movedInSet;
            if (logLines.length < MAX_LOG_SETS) {
                logLines.push("\"" + itemLabel(set.room.item, set.idx) + "\": aligned " + members.length + " (" + parts.join(" > ") + ")");
            }
        }

        if ((setsAligned + roomsRotatedOnly) > MAX_LOG_SETS) {
            logLines.push("... and " + ((setsAligned + roomsRotatedOnly) - MAX_LOG_SETS) + " more");
        }

        try { app.redraw(); } catch (eR) {}

        var elapsed = ((new Date().getTime() - T0) / 1000).toFixed(2);
        var summary = "Aligned " + setsAligned + " set(s) (" + itemsMoved + " objects)" +
            (roomsRotatedOnly > 0 ? ", rotated " + roomsRotatedOnly + " standalone room(s)" : "") +
            ", spacing " + spacing + " pt, in " + elapsed + "s.";
        var header = [
            summary,
            "Room names found: " + rooms.length + " (" + roomCounts.join(", ") + "), nearby candidates: " + cands.length,
            "Standalone rooms rotated only: " + roomsRotatedOnly + " | Skipped: " + roomsSkipped,
            "Spacing: " + spInfo.source,
            "Search radius: " + rdInfo.source,
            "Rotation: " + rotCfg.label
        ];
        if (dimLayers.length === 0) header.push("Layer \"" + DIM_LAYER + "\" not found.");
        if (ceilLayers.length === 0) header.push("Layer \"" + CEIL_LAYER + "\" not found.");

        if (setsAligned === 0 && roomsRotatedOnly === 0) {
            var none = "No room names have nearby texts within " + radius + " pt - nothing aligned.";
            return sendPanelResponse(false, none, [none].concat(header.slice(1)));
        }

        return sendPanelResponse(true, summary, header.concat(logLines));
    }

    var result;
    try {
        result = run();
    } catch (err) {
        var em = "Align failed: " + ((err && err.message) ? err.message : String(err));
        result = sendPanelResponse(false, em, [em]);
    }
    restoreAll();
    return result;
})();
