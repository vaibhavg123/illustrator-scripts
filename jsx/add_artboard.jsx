#target illustrator

(function () {
    // 1 inch = 72 points in Illustrator ExtendScript
    var PT_PER_INCH = 72;
    var LETTER_W = 8.5 * PT_PER_INCH;  // 612 pt
    var LETTER_H = 11.0 * PT_PER_INCH; // 792 pt

    var addCount = 1;
    var SPACING_PT = 0; // No vertical gap between artboards

    var doc;
    if (app.documents.length === 0) {
        doc = app.documents.add(DocumentColorSpace.RGB, LETTER_W, LETTER_H, 1);
        addCount = 0;
    } else {
        doc = app.activeDocument;
    }

    // Standard Illustrator artboardRect order: [left, top, right, bottom]
    // Y coordinates decrease going downward (e.g., 0 down to -792)
    var lastAb = doc.artboards[doc.artboards.length - 1];
    var anchorLeft = lastAb.artboardRect[0];

    // Find the lowest (most negative) bottom edge among existing artboards
    var minBottom = doc.artboards[0].artboardRect[3];
    for (var k = 1; k < doc.artboards.length; k++) {
        if (doc.artboards[k].artboardRect[3] < minBottom) {
            minBottom = doc.artboards[k].artboardRect[3];
        }
    }

    // Append 1 new Letter artboard flush downward
    for (var i = 0; i < addCount; i++) {
        var newTop = minBottom - SPACING_PT - (i * LETTER_H);
        var newBottom = newTop - LETTER_H;
        var newLeft = anchorLeft;
        var newRight = newLeft + LETTER_W;

        doc.artboards.add([newLeft, newTop, newRight, newBottom]);
    }

    // Rename all artboards in sequence: Artboard 1, Artboard 2, ...
    for (var idx = 0; idx < doc.artboards.length; idx++) {
        doc.artboards[idx].name = "Artboard " + (idx + 1);
    }

    doc.artboards.setActiveArtboardIndex(doc.artboards.length - 1);
    app.executeMenuCommand("fitall");
})();
