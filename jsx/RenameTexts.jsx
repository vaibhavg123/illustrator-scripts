#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open an Illustrator document first.");
        return;
    }

    var doc = app.activeDocument;

    // Cache layer usability so we avoid repeated DOM lookups
    var layerCache = {};
    function isLayerUsable(layer) {
        var key = layer.name + "_" + layer.typename;
        if (layerCache.hasOwnProperty(key)) {
            return layerCache[key];
        }
        var usable = (layer.visible && !layer.locked);
        layerCache[key] = usable;
        return usable;
    }

    function hasTextInsideGroup(groupItem) {
        if (groupItem.textFrames && groupItem.textFrames.length > 0) {
            return true;
        }
        for (var g = 0; g < groupItem.groupItems.length; g++) {
            if (hasTextInsideGroup(groupItem.groupItems[g])) {
                return true;
            }
        }
        return false;
    }

    var win = new Window("palette", "Ungrouping & Renaming Texts", undefined, { closeButton: false });
    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.preferredSize.width = 340;

    var statusText = win.add("statictext", undefined, "Scanning groups...");
    var progressBar = win.add("progressbar", undefined, 0, 100);
    progressBar.preferredSize.height = 18;

    win.center();
    win.show();

    doc.selection = null;

    var ungroupedCount = 0;
    var pass = 0;

    // Repeatedly ungroup any unlocked/visible group that contains text frames
    while (true) {
        pass++;
        var groups = doc.groupItems;
        var foundUngroupable = false;
        var totalGroups = groups.length;

        progressBar.maxvalue = Math.max(totalGroups, 1);
        progressBar.value = 0;
        statusText.text = "Ungroup pass " + pass + " (" + totalGroups + " groups)...";
        win.update();

        // Loop backward when modifying item collections
        for (var i = totalGroups - 1; i >= 0; i--) {
            if (i % 25 === 0 || i === totalGroups - 1) {
                progressBar.value = totalGroups - i;
                statusText.text = "Ungroup pass " + pass + ": checking group " + (totalGroups - i) + " of " + totalGroups;
                win.update();
            }

            var grp = groups[i];
            if (grp.locked || grp.hidden || !isLayerUsable(grp.layer)) {
                continue;
            }

            if (hasTextInsideGroup(grp)) {
                var parent = grp.parent;
                var items = grp.pageItems;
                for (var j = items.length - 1; j >= 0; j--) {
                    items[j].move(grp, ElementPlacement.PLACEAFTER);
                }
                grp.remove();
                ungroupedCount++;
                foundUngroupable = true;
            }
        }

        if (!foundUngroupable) {
            break;
        }
    }

    // Now process all text frames after ungrouping is complete
    var textFrames = doc.textFrames;
    var totalTexts = textFrames.length;

    progressBar.maxvalue = Math.max(totalTexts, 1);
    progressBar.value = 0;
    statusText.text = "Renaming " + totalTexts + " text frames...";
    win.update();

    var selectedItems = [];
    var renamedCount = 0;
    var skippedEmptyCount = 0;
    var skippedLockedOrHiddenCount = 0;
    var updateInterval = 50;

    for (var k = 0; k < totalTexts; k++) {
        if (k % updateInterval === 0 || k === totalTexts - 1) {
            progressBar.value = k + 1;
            statusText.text = "Renaming text " + (k + 1) + " of " + totalTexts + "...";
            win.update();
        }

        var tf = textFrames[k];
        if (tf.locked || tf.hidden || !isLayerUsable(tf.layer)) {
            skippedLockedOrHiddenCount++;
            continue;
        }

        var rawContents = tf.contents || "";
        if (rawContents.replace(/^\s+|\s+$/g, "").length === 0) {
            skippedEmptyCount++;
            continue;
        }

        tf.name = "Text_1";
        selectedItems.push(tf);
        renamedCount++;
    }

    if (selectedItems.length > 0) {
        doc.selection = selectedItems;
    }

    win.close();
    app.redraw();

    alert(
        "Completed!\n" +
        "Groups ungrouped: " + ungroupedCount + "\n" +
        "Renamed to 'Text_1': " + renamedCount + "\n" +
        "Selected: " + selectedItems.length + "\n" +
        "Ignored (empty): " + skippedEmptyCount + "\n" +
        "Skipped (locked/hidden): " + skippedLockedOrHiddenCount
    );
})();
