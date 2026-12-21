#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open an Illustrator document first.");
        return;
    }

    var doc = app.activeDocument;
    var textFrames = doc.textFrames;

    if (textFrames.length === 0) {
        alert("No text objects found in the active document.");
        return;
    }

    // Clear current selection
    doc.selection = null;

    var selectedCount = 0;
    var renamedCount = 0;

    for (var i = 0; i < textFrames.length; i++) {
        var tf = textFrames[i];
        var layer = tf.layer;

        // Skip text on hidden or locked layers, or locked/hidden individual items
        if (layer.visible && !layer.locked && !tf.locked && !tf.hidden) {
            tf.selected = true;
            selectedCount++;

            // Rename every matching text object to "Text_1"
            tf.name = "Text_1";
            renamedCount++;
        }
    }

    app.redraw();
    alert("Selected: " + selectedCount + " text frame(s)\nRenamed to 'Text_1': " + renamedCount);
})();
