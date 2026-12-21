#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open an Illustrator document first.");
        return;
    }

    var doc = app.activeDocument;
    var cancelled = false;

    var layerCache = {};
    function isLayerUsable(layer) {
        if (!layer) return false;
        var key = layer.name + "_" + layer.typename;
        if (layerCache.hasOwnProperty(key)) {
            return layerCache[key];
        }
        var usable = (layer.visible && !layer.locked);
        layerCache[key] = usable;
        return usable;
    }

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

    var win = new Window("palette", "Single-Pass Text Processor", undefined, { closeButton: false });
    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.preferredSize.width = 390;

    var statusText = win.add("statictext", undefined, "Starting single pass...");
    var countText = win.add("statictext", undefined, "Texts processed: 0 / 0 | Renamed: 0");
    var groupText = win.add("statictext", undefined, "Unpacked from groups: 0 | Empty groups removed: 0");
    var progressBar = win.add("progressbar", undefined, 0, 1);
    progressBar.preferredSize.height = 20;

    var btnRow = win.add("group");
    btnRow.orientation = "row";
    btnRow.alignment = ["right", "center"];
    var cancelBtn = btnRow.add("button", undefined, "Cancel");

    cancelBtn.onClick = function () {
        cancelled = true;
        cancelBtn.enabled = false;
        statusText.text = "Cancelling... stopping cleanly";
        win.update();
    };

    win.center();
    win.show();

    doc.selection = null;

    var extractedCount = 0;
    var removedEmptyGroupsCount = 0;
    var renamedCount = 0;
    var processedTextCount = 0;
    var totalTextsInDoc = doc.textFrames.length;
    var skippedEmptyCount = 0;
    var skippedLockedOrHiddenCount = 0;
    var selectedItems = [];

    function updateLoader(currentStep, maxStep, label) {
        var safeMax = Math.max(maxStep, 1);
        var safeVal = Math.max(0, Math.min(currentStep, safeMax));

        progressBar.maxvalue = safeMax;
        progressBar.value = safeVal;

        var pct = Math.round((safeVal / safeMax) * 100);
        statusText.text = label + " (" + pct + "%)";
        countText.text =
            "Texts processed: " + processedTextCount + " / " + totalTextsInDoc +
            " | Renamed: " + renamedCount;
        groupText.text =
            "Unpacked from groups: " + extractedCount +
            " | Empty groups removed: " + removedEmptyGroupsCount;

        // Update palette UI only (avoid app.redraw() during loop to keep undo clean & fast)
        win.update();
    }

    function handleTextFrame(tf) {
        if (cancelled || !tf || tf.typename !== "TextFrame") return;

        processedTextCount++;

        if (tf.locked || tf.hidden || !isLayerUsable(tf.layer)) {
            skippedLockedOrHiddenCount++;
            return;
        }

        var rawContents = tf.contents || "";
        if (rawContents.replace(/^\s+|\s+$/g, "").length === 0) {
            skippedEmptyCount++;
            return;
        }

        tf.name = "Text_1";
        selectedItems.push(tf);
        renamedCount++;
    }

    function processItemSinglePass(item) {
        if (cancelled || !item) return;

        if (item.typename === "TextFrame") {
            handleTextFrame(item);
            return;
        }

        if (item.typename === "GroupItem") {
            if (item.locked || item.hidden || !isLayerUsable(item.layer)) {
                return;
            }

            if (hasTextInsideGroup(item)) {
                // Snapshot direct children of this group in reverse order
                var directChildren = [];
                for (var c = item.pageItems.length - 1; c >= 0; c--) {
                    directChildren.push(item.pageItems[c]);
                }

                for (var idx = 0; idx < directChildren.length; idx++) {
                    if (cancelled) return;
                    var child = directChildren[idx];
                    if (!child) continue;

                    if (child.typename === "TextFrame") {
                        if (!child.locked && !child.hidden) {
                            child.move(item, ElementPlacement.PLACEAFTER);
                            extractedCount++;
                        }
                        handleTextFrame(child);
                    } else if (child.typename === "GroupItem") {
                        processItemSinglePass(child);
                    }
                }

                // Clean up group wrapper if now empty
                if (!cancelled && item.pageItems.length === 0) {
                    item.remove();
                    removedEmptyGroupsCount++;
                }
            }
        }
    }

    // Snapshot top-level pageItems in reverse order so moving/removing items never shifts indices
    var topItems = [];
    for (var t = doc.pageItems.length - 1; t >= 0; t--) {
        topItems.push(doc.pageItems[t]);
    }

    var totalTop = topItems.length;
    updateLoader(0, totalTop, "Single-pass processing");

    var stepMod = totalTop > 400 ? 10 : 1;

    for (var i = 0; i < totalTop; i++) {
        if (cancelled) break;

        processItemSinglePass(topItems[i]);

        if (i % stepMod === 0 || i === totalTop - 1 || cancelled) {
            updateLoader(i + 1, totalTop, "Single-pass processing");
        }
    }

    if (!cancelled) {
        updateLoader(totalTop, totalTop, "Finishing up");
    }

    if (selectedItems.length > 0) {
        doc.selection = selectedItems;
    }

    win.close();
    app.redraw();

    alert(
        (cancelled ? "Cancelled by User (Partial Run)\n" : "Completed (Single Pass)!\n") +
        "Texts processed: " + processedTextCount + " / " + totalTextsInDoc + "\n" +
        "Text frames unpacked from groups: " + extractedCount + "\n" +
        "Empty groups removed: " + removedEmptyGroupsCount + "\n" +
        "Renamed to 'Text_1': " + renamedCount + "\n" +
        "Selected (texts only): " + selectedItems.length + "\n" +
        "Ignored (empty text): " + skippedEmptyCount + "\n" +
        "Skipped (locked/hidden): " + skippedLockedOrHiddenCount
    );
})();
