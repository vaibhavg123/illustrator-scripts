#target illustrator

(function () {
    var DEFAULT_SPACING = 0;

    function trimStr(v) {
        return String(v === undefined || v === null ? "" : v).replace(/^\s+|\s+$/g, "");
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
                // ExtendScript fallback for simple JSON-like payloads
                return eval("(" + s + ")");
            } catch (e2) {}
        }
        return null;
    }

    function extractSpacing() {
        var candidates = [];

        // Check global / host-injected payload objects or JSON strings
        var payloadNames = ["VG_PAYLOAD", "panelPayload", "vgPayload", "scriptPayload", "payload", "inputPayload"];
        for (var i = 0; i < payloadNames.length; i++) {
            var name = payloadNames[i];
            var obj = null;
            if (typeof $.global[name] !== "undefined") {
                obj = parseJsonSafe($.global[name]);
            }
            if (!obj) {
                try {
                    obj = parseJsonSafe(eval(name));
                } catch (e) {}
            }
            if (obj && typeof obj === "object") {
                if (typeof obj.spacingPt !== "undefined") candidates.push({ val: obj.spacingPt, label: "Panel Input" });
                if (typeof obj.panelInput !== "undefined") candidates.push({ val: obj.panelInput, label: "Panel Input" });
                if (typeof obj.spacing !== "undefined") candidates.push({ val: obj.spacing, label: "Panel Input" });
                if (obj.align && typeof obj.align.spacingPt !== "undefined") {
                    candidates.push({ val: obj.align.spacingPt, label: "Panel Input" });
                }
            }
        }

        // Direct scalar variables if passed directly
        var directNames = ["spacingPt", "panelInput", "alignSpacing"];
        for (var j = 0; j < directNames.length; j++) {
            var dName = directNames[j];
            if (typeof $.global[dName] !== "undefined") {
                candidates.push({ val: $.global[dName], label: "Panel Input" });
            }
            try {
                var dVal = eval(dName);
                if (typeof dVal !== "undefined") {
                    candidates.push({ val: dVal, label: "Panel Input" });
                }
            } catch (e2) {}
        }

        for (var k = 0; k < candidates.length; k++) {
            var c = candidates[k];
            if (c.val === null || typeof c.val === "undefined") continue;
            var str = trimStr(c.val);
            if (!str) continue;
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

    function sendResponse(isOk, message, logLines, useAlertFallback) {
        var payloadObj = {
            ok: !!isOk,
            message: message,
            log: logLines || [message]
        };

        if (useAlertFallback) {
            alert(message);
        }

        if (typeof JSON !== "undefined" && typeof JSON.stringify === "function") {
            return JSON.stringify(payloadObj);
        }
        return '{"ok":' + (isOk ? "true" : "false") + ',"message":"' + String(message).replace(/"/g, '\\"') + '"}';
    }

    var isPanelCall = false;
    try {
        if (typeof $.global.VG_PAYLOAD !== "undefined" || typeof $.global.panelPayload !== "undefined" || typeof $.global.vgPayload !== "undefined") {
            isPanelCall = true;
        }
    } catch (e0) {}

    if (app.documents.length === 0) {
        return sendResponse(false, "No active Illustrator document open.", ["Open a document and select at least 2 objects."], !isPanelCall);
    }

    var doc = app.activeDocument;
    var sel = doc.selection;

    if (!sel || sel.length < 2) {
        var msg = "Select at least TWO objects to align vertically.";
        return sendResponse(false, msg, [msg], !isPanelCall);
    }

    var spInfo = extractSpacing();
    var spacing = spInfo.spacing;
    var spacingSource = spInfo.source;

    var objects = [];
    for (var i = 0; i < sel.length; i++) {
        var item = sel[i];
        var b = item.visibleBounds; // [left, top, right, bottom]
        objects.push({
            item: item,
            bounds: b,
            width: b[2] - b[0],
            height: b[1] - b[3]
        });
    }

    // Sort top-to-bottom (Illustrator Y increases upward)
    objects.sort(function (a, b) {
        return b.bounds[1] - a.bounds[1];
    });

    var baseObj = objects[0];
    var targetCenterX = (baseObj.bounds[0] + baseObj.bounds[2]) / 2;
    var currentBottomY = baseObj.bounds[3];

    for (var i = 1; i < objects.length; i++) {
        var currObj = objects[i];
        var b = currObj.bounds;

        var currCenterX = (b[0] + b[2]) / 2;
        var shiftX = targetCenterX - currCenterX;

        var targetTopY = currentBottomY - spacing;
        var shiftY = targetTopY - b[1];

        currObj.item.translate(shiftX, shiftY);

        var updatedBounds = currObj.item.visibleBounds;
        currentBottomY = updatedBounds[3];
    }

    var summary = "Aligned " + objects.length + " objects vertically (" + spacing + " pt).";
    var logs = [
        "Objects aligned: " + objects.length,
        "Applied spacing: " + spacing + " pt",
        "Source: " + spacingSource
    ];

    return sendResponse(true, summary, logs, !isPanelCall);
})();