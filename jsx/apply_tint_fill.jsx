/*
 * For each selected path:
 *   1. moves the original to the BOTTOM of its layer
 *   2. puts a copy DIRECTLY ABOVE the original: fill from the panel (default #5E7E94), no stroke, 25% opacity
 */
#target illustrator

function vgTintFillCopy(hex, opacity, fromPanel) {
    function report(ok, message) {
        if (!fromPanel && !ok) alert(message);
        return '{"ok":' + ok + ',"message":"' + message + '"}';
    }

    var h = String(hex || "").replace(/^\s+|\s+$/g, "").replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, "$&$&");
    if (!/^[0-9a-f]{6}$/i.test(h)) return report(false, "Enter a valid hex colour, for example #5E7E94.");

    if (app.documents.length === 0) return report(false, "Open a document first.");
    var sel = app.activeDocument.selection;
    if (!sel || !sel.length || sel.typename === "TextRange") return report(false, "Select one or more paths first.");

    var color = new RGBColor();
    color.red = parseInt(h.substr(0, 2), 16);
    color.green = parseInt(h.substr(2, 2), 16);
    color.blue = parseInt(h.substr(4, 2), 16);

    function usable(item) {
        if (item.typename === "PathItem") return !item.guides && !item.clipping;
        if (item.typename === "CompoundPathItem") return true;
        if (item.typename === "GroupItem") return !item.clipped;
        return false;                                   // text, images etc.
    }

    function paintPath(path) {
        if (path.guides || path.clipping) return;
        path.filled = true;
        path.fillColor = color;
        path.stroked = false;
    }

    function paint(item) {
        var i;
        if (item.typename === "PathItem") paintPath(item);
        else if (item.typename === "CompoundPathItem") {
            for (i = 0; i < item.pathItems.length; i++) paintPath(item.pathItems[i]);
        } else if (item.typename === "GroupItem") {
            for (i = 0; i < item.pageItems.length; i++) paint(item.pageItems[i]);
        }
    }

    var items = [], copies = [], failed = 0, i;
    for (i = 0; i < sel.length; i++) if (usable(sel[i])) items.push(sel[i]);
    if (!items.length) return report(false, "The selection has no paths.");

    // Originals to the bottom (top item first, so their stacking order is kept)
    for (i = 0; i < items.length; i++) {
        try { items[i].move(items[i].layer, ElementPlacement.PLACEATEND); } catch (e) {}
    }

    // Each copy goes directly above its own original
    for (i = 0; i < items.length; i++) {
        try {
            var copy = items[i].duplicate(items[i], ElementPlacement.PLACEBEFORE);
            paint(copy);
            copy.opacity = opacity;
            copies.push(copy);
        } catch (e2) { failed++; }
    }

    app.activeDocument.selection = null;
    for (i = 0; i < copies.length; i++) copies[i].selected = true;
    app.redraw();

    if (failed) return report(false, failed + " item(s) could not be copied. Check for locked or hidden layers.");
    return report(true, copies.length + " tinted copies added in #" + h + ".");
}

// Colour comes from the panel; run from File > Scripts it uses the default.
(function () {
    var data = null;
    try { data = eval("(" + $.global.VG_PAYLOAD + ")"); } catch (e) {}
    var fromPanel = !!(data && data.tintHex !== undefined);
    return vgTintFillCopy(fromPanel ? data.tintHex : "#5E7E94", 25, fromPanel);
})();
