#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open a document first.");
        return;
    }

    var doc = app.activeDocument;
    var sel = doc.selection;

    if (!sel || sel.length === 0) {
        alert("Please select at least one text object.");
        return;
    }

    // Sanitize layer names (trim whitespace and replace line breaks with spaces)
    function sanitizeLayerName(rawName) {
        var cleaned = rawName.replace(/[\r\n]+/g, " ").replace(/^\s+|\s+$/g, "");
        return cleaned.length > 0 ? cleaned : "Untitled Text Layer";
    }

    // Find an existing layer by name or create a new one
    function getOrCreateLayer(name) {
        for (var i = 0; i < doc.layers.length; i++) {
            if (doc.layers[i].name === name) {
                return doc.layers[i];
            }
        }
        var newLayer = doc.layers.add();
        newLayer.name = name;
        return newLayer;
    }

    var movedCount = 0;

    for (var i = 0; i < sel.length; i++) {
        var item = sel[i];

        if (item.typename === "TextFrame") {
            var layerName = sanitizeLayerName(item.contents);
            var targetLayer = getOrCreateLayer(layerName);

            // Move the text frame to the top of the target layer
            item.move(targetLayer, ElementPlacement.PLACEATBEGINNING);
            movedCount++;
        }
    }

    if (movedCount === 0) {
        alert("None of the selected objects were text frames.");
    }
})();