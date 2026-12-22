/*
 * Universal colour apply: fills, strokes and texts -> RGB hex chosen in the panel.
 * Target: current selection; if nothing is selected, the whole document.
 */
#target illustrator

function vgApplyColor(hex) {
    var stats = { fills: 0, strokes: 0, texts: 0, skipped: 0 };

    function result(ok, message) {
        var safe = String(message).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ");
        return '{"ok":' + ok + ',"message":"' + safe + '"}';
    }

    function toRGB(value) {
        var h = String(value || "").replace(/^\s+|\s+$/g, "").replace(/^#/, "");
        if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, "$&$&");
        if (!/^[0-9a-f]{6}$/i.test(h)) return null;
        var c = new RGBColor();
        c.red = parseInt(h.substr(0, 2), 16);
        c.green = parseInt(h.substr(2, 2), 16);
        c.blue = parseInt(h.substr(4, 2), 16);
        return { color: c, hex: "#" + h.toLowerCase() };
    }

    function accessible(item) {
        while (item && item.typename !== "Document") {
            if (item.typename === "Layer") {
                if (item.locked || !item.visible) return false;
            } else if (item.locked || item.hidden) {
                return false;
            }
            item = item.parent;
        }
        return true;
    }

    function paintPath(path, color) {
        if (path.guides || path.clipping) return;
        if (path.filled && path.fillColor.typename !== "NoColor") {
            path.fillColor = color;
            stats.fills++;
        }
        if (path.stroked && path.strokeColor.typename !== "NoColor") {
            path.strokeColor = color;
            stats.strokes++;
        }
    }

    function paintText(range, color) {
        if (!range || range.length === 0) return;
        var chars = range.characters, changed = false;
        for (var i = 0; i < chars.length; i++) {
            var attrs = chars[i].characterAttributes;
            if (attrs.fillColor.typename !== "NoColor") {
                attrs.fillColor = color;
                changed = true;
            }
        }
        if (changed) stats.texts++;
    }

    function walk(item, color) {
        try {
            if (!accessible(item)) { stats.skipped++; return; }
            var i;
            if (item.typename === "GroupItem") {
                for (i = 0; i < item.pageItems.length; i++) walk(item.pageItems[i], color);
            } else if (item.typename === "CompoundPathItem") {
                for (i = 0; i < item.pathItems.length; i++) paintPath(item.pathItems[i], color);
            } else if (item.typename === "PathItem") {
                paintPath(item, color);
            } else if (item.typename === "TextFrame") {
                paintText(item.textRange, color);
            }
        } catch (e) {
            stats.skipped++;
        }
    }

    if (app.documents.length === 0) return result(false, "Please open an Illustrator document first.");
    var target = toRGB(hex);
    if (!target) return result(false, "Enter a valid hex colour, for example #0a2041.");

    var doc = app.activeDocument, sel = doc.selection, scope = "selection", i;

    if (sel && sel.typename === "TextRange") {          // text highlighted with the Type tool
        paintText(sel, target.color);
    } else if (sel && sel.length > 0) {
        for (i = 0; i < sel.length; i++) walk(sel[i], target.color);
    } else {
        scope = "whole document";
        for (i = 0; i < doc.pageItems.length; i++) {    // top-level items only; walk() handles children
            if (doc.pageItems[i].parent.typename === "Layer") walk(doc.pageItems[i], target.color);
        }
    }

    app.redraw();
    return result(true, "Applied " + target.hex + " to " + scope + ": " + stats.fills + " fills, " +
        stats.strokes + " strokes, " + stats.texts + " texts, " + stats.skipped + " skipped.");
}

// Read the colour sent by the panel; the last expression is returned to it.
(function () {
    var hex = "";
    try { hex = eval("(" + $.global.VG_PAYLOAD + ")").colorHex; } catch (e) {}
    return vgApplyColor(hex);
})();
