#target illustrator

(function () {
    var DEFAULT_SPACING = 0;

    function trimStr(v) {
        return String(v === undefined || v === null ? "" : v).replace(/^\s+|\s+$/g, "");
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

    function pushSpacingCandidates(obj, candidates) {
        if (!obj || typeof obj !== "object") return;
        if (typeof obj.verticalSpacingPt !== "undefined") {
            candidates.push({ val: obj.verticalSpacingPt, label: "Vertical Spacing Input" });
        }
        if (typeof obj.spacingPt !== "undefined") {
            candidates.push({ val: obj.spacingPt, label: "Vertical Spacing Input" });
        }
        if (typeof obj.panelInput !== "undefined") {
            candidates.push({ val: obj.panelInput, label: "Vertical Spacing Input" });
        }
        if (typeof obj.spacing !== "undefined") {
            candidates.push({ val: obj.spacing, label: "Vertical Spacing Input" });
        }
        if (obj.align && typeof obj.align === "object") {
            if (typeof obj.align.verticalSpacingPt !== "undefined") {
                candidates.push({ val: obj.align.verticalSpacingPt, label: "Vertical Spacing Input" });
            }
            if (typeof obj.align.spacingPt !== "undefined") {
                candidates.push({ val: obj.align.spacingPt, label: "Vertical Spacing Input" });
            }
        }
    }

    function extractSpacing() {
        var candidates = [];

        var payloadNames = ["VG_PAYLOAD", "panelPayload", "vgPayload", "scriptPayload", "payload", "inputPayload"];
        for (var i = 0; i < payloadNames.length; i++) {
            var name = payloadNames[i];
            var obj = null;
            try {
                if (typeof $.global !== "undefined" && typeof $.global[name] !== "undefined") {
                    obj = parseJsonSafe($.global[name]);
                }
            } catch (e1) {}
            if (!obj) {
                try {
                    obj = parseJsonSafe(eval(name));
                } catch (e2) {}
            }
            pushSpacingCandidates(obj, candidates);
        }

        var directNames = ["verticalSpacingPt", "spacingPt", "panelInput", "alignSpacing"];
        for (var j = 0; j < directNames.length; j++) {
            var dName = directNames[j];
            try {
                if (typeof $.global !== "undefined" && typeof $.global[dName] !== "undefined") {
                    candidates.push({ val: $.global[dName], label: "Vertical Spacing Input" });
                }
            } catch (e1) {}
            try {
                var dVal = eval(dName);
                if (typeof dVal !== "undefined") {
                    candidates.push({ val: dVal, label: "Vertical Spacing Input" });
                }
            } catch (e2) {}
        }

        for (var k = 0; k < candidates.length; k++) {
            var c = candidates[k];
            if (c.val === null || typeof c.val === "undefined") continue;
            var str = trimStr(c.val);
            if (!str || str === "-" || str === ".") continue;
            var num = Number(str);
            if (!isNaN(num) && isFinite(num)) {
                return {
                    spacing: num,
                    source: c.label + " (" + num + "pt)"
                };
            }
        }

        return {
            spacing: DEFAULT_SPACING,
            source: "Default (" + DEFAULT_SPACING + "pt)"
        };
    }

    function sendPanelResponse(isOk, message, logLines) {
        var lines = (logLines && logLines.length) ? logLines : [message];
        var payloadObj = {
            ok: !!isOk,
            message: message,
            summary: message,
            log: lines
        };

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

    function isItemUsable(item) {
        if (!item || typeof item.translate !== "function") return false;
        try {
            if (item.locked || item.hidden) return false;
            if (item.layer && (item.layer.locked || !item.layer.visible)) return false;
            var b = item.visibleBounds;
            if (!b || b.length < 4) return false;
            for (var i = 0; i < 4; i++) {
                if (typeof b[i] !== "number" || isNaN(b[i]) || !isFinite(b[i])) return false;
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    if (app.documents.length === 0) {
        var noDocMsg = "No active Illustrator document open.";
        return sendPanelResponse(false, noDocMsg, [noDocMsg, "Open a document and select at least 2 objects."]);
    }

    var doc = app.activeDocument;
    var sel = doc.selection;

    if (!sel || sel.length < 2) {
        var selMsg = "Select at least TWO objects to align vertically.";
        return sendPanelResponse(false, selMsg, [selMsg]);
    }

    var objects = [];
    var skippedCount = 0;
    for (var i = 0; i < sel.length; i++) {
        var item = sel[i];
        if (!isItemUsable(item)) {
            skippedCount++;
            continue;
        }
        var b = item.visibleBounds; // [left, top, right, bottom]
        objects.push({
            item: item,
            bounds: b,
            width: b[2] - b[0],
            height: b[1] - b[3]
        });
    }

    if (objects.length < 2) {
        var usableMsg = "At least TWO unlocked, visible objects are required to align vertically.";
        return sendPanelResponse(false, usableMsg, [
            usableMsg,
            "Selected items: " + sel.length + ", skipped locked/hidden/invalid: " + skippedCount
        ]);
    }

    var spInfo = extractSpacing();
    var spacing = spInfo.spacing;
    var spacingSource = spInfo.source;

    // Sort top-to-bottom (Illustrator Y increases upward)
    objects.sort(function (a, b) {
        if (b.bounds[1] !== a.bounds[1]) {
            return b.bounds[1] - a.bounds[1];
        }
        return a.bounds[0] - b.bounds[0];
    });

    var baseObj = objects[0];
    var targetCenterX = (baseObj.bounds[0] + baseObj.bounds[2]) / 2;
    var currentBottomY = baseObj.bounds[3];
    var alignedCount = 1;

    for (var idx = 1; idx < objects.length; idx++) {
        var currObj = objects[idx];
        var cb = currObj.bounds;

        var currCenterX = (cb[0] + cb[2]) / 2;
        var shiftX = targetCenterX - currCenterX;

        var targetTopY = currentBottomY - spacing;
        var shiftY = targetTopY - cb[1];

        if (isFinite(shiftX) && isFinite(shiftY)) {
            currObj.item.translate(shiftX, shiftY);
            alignedCount++;
            var updatedBounds = currObj.item.visibleBounds;
            if (updatedBounds && updatedBounds.length >= 4 && isFinite(updatedBounds[3])) {
                currentBottomY = updatedBounds[3];
            } else {
                currentBottomY = currentBottomY - spacing - currObj.height;
            }
        }
    }

    var successMsg = "Aligned " + alignedCount + " objects vertically (" + spacing + " pt).";
    var logs = [
        "Objects aligned: " + alignedCount,
        "Applied spacing: " + spacing + " pt",
        "Source: " + spacingSource
    ];
    if (skippedCount > 0) {
        logs.push("Skipped locked/hidden items: " + skippedCount);
    }

    return sendPanelResponse(true, successMsg, logs);
})();
