#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open an Illustrator document first.");
        return;
    }

    var doc = app.activeDocument;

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

    // Returns true only if this group contains at least one TextFrame (directly or in nested groups)
    function hasTextInsideGroup(groupItem) {
        if (!groupItem || groupItem.typename !== "GroupItem") {
            return false;
        }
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

    // Move only TextFrame items out of the group so non-text graphics stay grouped
    function extractTextFramesFromGroup(groupItem) {
        var moved = false;
        var tfs = groupItem.textFrames;
        for (var j = tfs.length - 1; j >= 0; j--) {
            var tf = tfs[j];
            if (tf && tf.typename === "TextFrame" && !tf.locked && !tf.hidden) {
                tf.move(groupItem, ElementPlacement.PLACEAFTER);
                moved = true;
            }
        }
        return moved;
    }

    var win = new Window("palette", "Processing Text Frames Only", undefined, { closeButton: false });
    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.preferredSize.width = 340;

    var statusText = win.add("statictext", undefined, "Scanning groups with text...");
    var progressBar = win.add("progressbar", undefined, 0, 100);
    progressBar.preferredSize.height = 18;

    win.center();
    win.show();

    doc.selection = null;

    var extractedCount = 0;
    var removedEmptyGroupsCount = 0;
    var pass = 0;

    // Repeatedly unpack text frames from unlocked/visible groups containing text
    while (true) {
        pass++;
        var groups = doc.groupItems;
        var foundActivity = false;
        var totalGroups = groups.length;

        progressBar.maxvalue = Math.max(totalGroups, 1);
        progressBar.value = 0;
        statusText.text = "Text-group pass " + pass + " (" + totalGroups + " groups)...";
        win.update();

        for (var i = totalGroups - 1; i >= 0; i--) {
            if (i % 25 === 0 || i === totalGroups - 1) {
                progressBar.value = totalGroups - i;
                statusText.text = "Text-group pass " + pass + ": " + (totalGroups - i) + " of " + totalGroups;
                win.update();
            }

            var grp = groups[i];
            if (!grp || grp.typename !== "GroupItem" || grp.locked || grp.hidden || !isLayerUsable(grp.layer)) {
                continue;
            }

            if (hasTextInsideGroup(grp)) {
                // First handle nested groups inside this group
                for (var sub = grp.groupItems.length - 1; sub >= 0; sub--) {
                    var subGrp = grp.groupItems[sub];
                    if (subGrp && !subGrp.locked && !subGrp.hidden && hasTextInsideGroup(subGrp)) {
                        if (extractTextFramesFromGroup(subGrp)) {
                            extractedCount++;
                            foundActivity = true;
                        }
                    }
                }

                if (extractTextFramesFromGroup(grp)) {
                    extractedCount++;
                    foundActivity = true;
                }

                // If nothing remains inside the group, remove the empty group wrapper
                if (grp.pageItems.length === 0) {
                    grp.remove();
                    removedEmptyGroupsCount++;
                    foundActivity = true;
                }
            }
        }

        if (!foundActivity) {
            break;
        }
    }

    // Rename and select ONLY TextFrame objects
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
        if (!tf || tf.typename !== "TextFrame") {
            continue;
        }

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
        "Text groups unpacked: " + extractedCount + "\n" +
        "Empty groups removed: " + removedEmptyGroupsCount + "\n" +
        "Renamed to 'Text_1': " + renamedCount + "\n" +
        "Selected (texts only): " + selectedItems.length + "\n" +
        "Ignored (empty text): " + skippedEmptyCount + "\n" +
        "Skipped (locked/hidden): " + skippedLockedOrHiddenCount
    );
})();
