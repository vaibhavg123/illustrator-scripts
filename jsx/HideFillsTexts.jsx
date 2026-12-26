#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open a document first.");
        return;
    }

    var doc = app.activeDocument;
    var sel = doc.selection;

    if (!sel || sel.length === 0) {
        alert("Please select a graphic first.");
        return;
    }

    var hiddenCount = 0;
    var strippedFillCount = 0;

    app.executeMenuCommand("deselectall"); // Optional: keeps selection state clean

    for (var i = 0; i < sel.length; i++) {
        processItem(sel[i]);
    }

    alert(
        "Done.\n" +
        "Hidden items (text & fill paths): " + hiddenCount + "\n" +
        "Removed fill from stroked paths: " + strippedFillCount
    );

    function isDashedPath(pathItem) {
        return pathItem.typename === "PathItem" &&
               pathItem.stroked === true &&
               pathItem.strokeDashes &&
               pathItem.strokeDashes.length > 0;
    }

    function isSolidStrokeLine(pathItem) {
        return pathItem.typename === "PathItem" &&
               pathItem.stroked === true &&
               (!pathItem.strokeDashes || pathItem.strokeDashes.length === 0);
    }

    function processItem(item) {
        if (!item || item.locked) return;

        // 1. If it's a group, inspect children recursively
        if (item.typename === "GroupItem") {
            for (var g = 0; g < item.pageItems.length; g++) {
                processItem(item.pageItems[g]);
            }
            return;
        }

        // 2. Hide all text objects
        if (item.typename === "TextFrame") {
            item.hidden = true;
            hiddenCount++;
            return;
        }

        // 3. Handle compound paths (often used for filled shapes with cutouts)
        if (item.typename === "CompoundPathItem") {
            var hasStrokedChild = false;
            for (var c = 0; c < item.pathItems.length; c++) {
                if (item.pathItems[c].stroked) {
                    hasStrokedChild = true;
                    break;
                }
            }
            if (!hasStrokedChild) {
                item.hidden = true;
                hiddenCount++;
            } else {
                for (var c2 = 0; c2 < item.pathItems.length; c2++) {
                    processItem(item.pathItems[c2]);
                }
            }
            return;
        }

        // 4. Handle individual PathItems
        if (item.typename === "PathItem") {
            var keepsStroke = isSolidStrokeLine(item) || isDashedPath(item);

            if (keepsStroke) {
                item.hidden = false;

                // If the path has both a stroke and a fill, turn off the fill
                // so only the stroke/dashed line remains visible
                if (item.filled === true) {
                    item.filled = false;
                    strippedFillCount++;
                }
            } else if (item.filled === true) {
                // Pure fill path (no stroke) -> hide it
                item.hidden = true;
                hiddenCount++;
            }
        }
    }
})();