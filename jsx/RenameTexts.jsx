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

    // Create loading / progress window
    var win = new Window("palette", "Processing Text Frames", undefined, { closeButton: false });
    win.orientation = "column";
    win.alignChildren = ["fill", "top"];
    win.preferredSize.width = 320;

    var statusText = win.add("statictext", undefined, "Preparing...");
    var progressBar = win.add("progressbar", undefined, 0, textFrames.length);
    progressBar.preferredSize.height = 18;

    win.center();
    win.show();
    app.redraw();

    // Clear current selection
    doc.selection = null;

    var selectedCount = 0;
    var renamedCount = 0;
    var skippedEmptyCount = 0;

    for (var i = 0; i < textFrames.length; i++) {
        var tf = textFrames[i];
        var layer = tf.layer;

        progressBar.value = i + 1;
        statusText.text = "Checking text " + (i + 1) + " of " + textFrames.length + "...";
        win.update();

        // Skip hidden/locked layers or locked/hidden items
        if (!layer.visible || layer.locked || tf.locked || tf.hidden) {
            continue;
        }

        // Ignore empty text frames (no characters or only whitespace/newlines)
        var rawContents = tf.contents || "";
        var trimmedContents = rawContents.replace(/^\s+|\s+$/g, "");
        if (trimmedContents.length === 0) {
            skippedEmptyCount++;
            continue;
        }

        tf.selected = true;
        selectedCount++;

        tf.name = "Text_1";
        renamedCount++;
    }

    win.close();
    app.redraw();

    alert(
        "Done!\n" +
        "Selected: " + selectedCount + "\n" +
        "Renamed to 'Text_1': " + renamedCount + "\n" +
        "Ignored (empty): " + skippedEmptyCount
    );
})();
