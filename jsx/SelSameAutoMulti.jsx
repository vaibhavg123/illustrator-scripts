/* ==========================================================================
   scripts/SelSameAutoMulti.jsx
   Selects exact-matching TextFrame objects by content, or graphic PageItems
   by Width & Height (in points) across the active document.
   ========================================================================== */

#target illustrator

(function () {
    var TOLERANCE = 0.0001; // Points tolerance for graphic width/height matching

    if (app.documents.length === 0) {
        alert("No open document found.");
        return;
    }

    if (!app.selection || app.selection.length === 0) {
        alert("Please select a reference object first, then run the script.");
        return;
    }

    var doc = app.activeDocument;
    var rawSel = app.selection[0];

    // If user selected a GroupItem, dig down to the first TextFrame if present
    function findFirstTextFrame(item) {
        if (!item) return null;
        if (item.typename === "TextFrame") return item;
        if (item.typename === "GroupItem") {
            for (var i = 0; i < item.pageItems.length; i++) {
                var found = findFirstTextFrame(item.pageItems[i]);
                if (found) return found;
            }
        }
        return null;
    }

    function isLocked(item) {
        try {
            if (item.locked) return true;
            var layer = item.layer;
            while (layer) {
                if (layer.locked) return true;
                layer = (layer.typename === "Layer") ? layer.parent : null;
            }
            return false;
        } catch (e) {
            return true;
        }
    }

    function getWidth(item) {
        var b = item.geometricBounds;
        return Math.abs(b[2] - b[0]);
    }

    function getHeight(item) {
        var b = item.geometricBounds;
        return Math.abs(b[1] - b[3]);
    }

    function approxEqual(a, b, tol) {
        return Math.abs(a - b) <= tol;
    }

    function findExactTextMatches(targetText) {
        var matches = [];
        for (var i = 0; i < doc.textFrames.length; i++) {
            var tf = doc.textFrames[i];
            if (isLocked(tf)) continue;
            if (tf.contents === targetText) {
                matches.push(tf);
            }
        }
        return matches;
    }

    function collectGraphics(container, outList) {
        for (var i = 0; i < container.pageItems.length; i++) {
            var item = container.pageItems[i];
            if (isLocked(item)) continue;
            if (item.typename === "TextFrame") continue;
            if (item.typename === "GroupItem") {
                collectGraphics(item, outList);
            } else {
                outList.push(item);
            }
        }
    }

    function findGraphicSizeMatches(targetItem) {
        var targetW = getWidth(targetItem);
        var targetH = getHeight(targetItem);
        var graphics = [];
        var matches = [];

        collectGraphics(doc, graphics);

        for (var i = 0; i < graphics.length; i++) {
            var g = graphics[i];
            try {
                var w = getWidth(g);
                var h = getHeight(g);
                if (approxEqual(w, targetW, TOLERANCE) && approxEqual(h, targetH, TOLERANCE)) {
                    matches.push(g);
                }
            } catch (e) {
                // Skip items without valid geometricBounds
            }
        }
        return matches;
    }

    var targetTextFrame = findFirstTextFrame(rawSel);
    var matches = [];

    if (targetTextFrame) {
        matches = findExactTextMatches(targetTextFrame.contents);
        if (matches.length === 0) {
            alert(
                "No exact matching text objects found.\n" +
                "Selected text: \"" + targetTextFrame.contents + "\"\n" +
                "Total TextFrames in document: " + doc.textFrames.length
            );
            return;
        }
    } else {
        matches = findGraphicSizeMatches(rawSel);
        if (matches.length === 0) {
            alert(
                "No matching objects found.\n" +
                "Selected item type: " + rawSel.typename +
                " (Note: Symbol/Placed items are not TextFrames)"
            );
            return;
        }
    }

    doc.selection = null;
    var selectedCount = 0;
    for (var j = 0; j < matches.length; j++) {
        try {
            matches[j].selected = true;
            selectedCount++;
        } catch (err) {
            // Skip items on hidden layers or non-selectable sub-items
        }
    }
    app.redraw();

    if (selectedCount === 0) {
        alert("Found " + matches.length + " match(es), but none could be selected (check hidden layers).");
    }
})();
