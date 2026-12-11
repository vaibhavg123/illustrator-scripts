
#target illustrator

(function () {

    if (app.documents.length === 0) {
        alert("Please open an Illustrator document.");
        return;
    }

    var doc = app.activeDocument;

    if (doc.selection.length !== 1 ||
        doc.selection[0].typename !== "TextFrame") {
        alert("Please select one text object.");
        return;
    }

    var text = doc.selection[0];

    // Get text bounds
    var bounds = text.visibleBounds;

    var left   = bounds[0] - 5;
    var top    = bounds[1] + 5;
    var right  = bounds[2] + 5;
    var bottom = bounds[3] - 5;

    // Create rectangle in the same parent as text
    var parent = text.parent;
    var rect = parent.pathItems.rectangle(
        top,
        left,
        right - left,
        top - bottom
    );

    // White fill, no stroke
    rect.filled = true;
    rect.fillColor = new RGBColor();
    rect.fillColor.red = 255;
    rect.fillColor.green = 255;
    rect.fillColor.blue = 255;
    rect.stroked = false;

    // Move rectangle directly below text
    rect.move(text, ElementPlacement.PLACEAFTER);

    // Deselect rectangle
    doc.selection = null;

    alert("White background rectangle created!");

})();
