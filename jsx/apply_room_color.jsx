#target illustrator

(function () {
    function jsonStr(s) {
        return '"' + String(s)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n") + '"';
    }

    function jsonResult(ok, message, logArr) {
        var items = [];
        if (logArr && logArr.length) {
            for (var i = 0; i < logArr.length; i++) {
                items.push(jsonStr(logArr[i]));
            }
        }
        return '{"ok":' + (ok ? "true" : "false") +
            ',"message":' + jsonStr(message) +
            ',"log":[' + items.join(",") + ']}';
    }

    function readPayload() {
        var raw = $.global.VG_PAYLOAD ||
            $.global.panelPayload ||
            $.global.vgPayload ||
            $.global.scriptPayload;
        if (!raw) return {};
        if (typeof raw === "object") return raw;
        try {
            return eval("(" + String(raw) + ")");
        } catch (e) {
            return {};
        }
    }

    function normalizeHex(hex) {
        if (typeof hex !== "string") return null;
        var clean = hex.replace(/^\s*#/, "").replace(/\s+/g, "");
        if (/^[0-9a-fA-F]{3}$/.test(clean)) {
            clean =
                clean.charAt(0) + clean.charAt(0) +
                clean.charAt(1) + clean.charAt(1) +
                clean.charAt(2) + clean.charAt(2);
        }
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
        return "#" + clean.toLowerCase();
    }

    function hexToRGBColor(hex) {
        var normalized = normalizeHex(hex);
        if (!normalized) return null;
        var clean = normalized.substring(1);
        var rgbColor = new RGBColor();
        rgbColor.red = parseInt(clean.substring(0, 2), 16);
        rgbColor.green = parseInt(clean.substring(2, 4), 16);
        rgbColor.blue = parseInt(clean.substring(4, 6), 16);
        return rgbColor;
    }

    function applyFillToSelection(item, rgbColor, stats) {
        if (!item) return;
        if (item.locked || item.hidden) {
            stats.skipped++;
            return;
        }
        if (item.typename === "PathItem") {
            if (item.clipping) {
                stats.skipped++;
                return;
            }
            item.filled = true;
            item.fillColor = rgbColor;
            stats.applied++;
        } else if (item.typename === "CompoundPathItem") {
            for (var i = 0; i < item.pathItems.length; i++) {
                applyFillToSelection(item.pathItems[i], rgbColor, stats);
            }
        } else if (item.typename === "GroupItem") {
            for (var j = 0; j < item.pageItems.length; j++) {
                applyFillToSelection(item.pageItems[j], rgbColor, stats);
            }
        } else {
            stats.skipped++;
        }
    }

    if (app.documents.length === 0) {
        return jsonResult(false, "Please open a document first.");
    }

    var payload = readPayload();
    var label = payload.roomColorName || "Room Color";
    var rawHex = payload.roomColorHex || payload.colorHex || "";
    var normalized = normalizeHex(rawHex);
    if (!normalized) {
        return jsonResult(false, "Invalid hex color for " + label + ': "' + rawHex + '". Use a 3- or 6-digit hex code.');
    }

    var doc = app.activeDocument;
    var sel = doc.selection;
    if (!sel || sel.length === 0) {
        return jsonResult(false, "Select one or more graphics first, then click Apply for " + label + ".");
    }

    var rgbColor = hexToRGBColor(normalized);
    var stats = { applied: 0, skipped: 0 };

    try {
        for (var i = 0; i < sel.length; i++) {
            applyFillToSelection(sel[i], rgbColor, stats);
        }
        app.redraw();
    } catch (err) {
        return jsonResult(false, "Error applying " + label + ": " + err.message);
    }

    if (stats.applied === 0) {
        return jsonResult(
            false,
            "No editable vector paths found in selection.",
            ["Selected items: " + sel.length, "Skipped (locked/hidden/clipping/non-path): " + stats.skipped]
        );
    }

    var msg = "Applied " + label + " (" + normalized.toUpperCase() + ") to " + stats.applied + " path(s).";
    var log = [
        "Room: " + label,
        "Hex: " + normalized.toUpperCase() + " (RGB " + rgbColor.red + ", " + rgbColor.green + ", " + rgbColor.blue + ")",
        "Paths filled: " + stats.applied
    ];
    if (stats.skipped > 0) log.push("Skipped (locked/hidden/clipping/non-path): " + stats.skipped);

    return jsonResult(true, msg, log);
})();
