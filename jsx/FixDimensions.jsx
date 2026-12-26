#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open a document first.");
        return;
    }

    var doc = app.activeDocument;
    var targets = [];

    // Process selected text frames if any are selected; otherwise check all text frames in the document
    if (doc.selection && doc.selection.length > 0) {
        for (var i = 0; i < doc.selection.length; i++) {
            if (doc.selection[i].typename === "TextFrame") {
                targets.push(doc.selection[i]);
            }
        }
    }

    if (targets.length === 0) {
        for (var j = 0; j < doc.textFrames.length; j++) {
            targets.push(doc.textFrames[j]);
        }
    }

    // Matches dimensions like 12'-1"X 10'-8", 12'-1"X10'-8", 16'-1"x 14'-1", 16'-1"×14'-1"
    var dimensionRegex = /(\d+['’]\s*-\s*\d+["”])\s*[x×]\s*(\d+['’]\s*-\s*\d+["”])/gi;
    var updatedCount = 0;

    for (var k = 0; k < targets.length; k++) {
        var tf = targets[k];
        var originalText = tf.contents;
        var newText = originalText.replace(dimensionRegex, "$1 x $2");

        if (newText !== originalText) {
            tf.contents = newText;
            updatedCount++;
        }
    }

    alert("Updated " + updatedCount + " dimension text frame(s).");
})();
