#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open a document first.");
        return;
    }

    var doc = app.activeDocument;
    var movedCount = 0;

    function processContainer(container) {
        // Collect text frames in this container first so moving items
        // does not shift indices mid-iteration.
        var texts = [];
        for (var i = 0; i < container.textFrames.length; i++) {
            texts.push(container.textFrames[i]);
        }

        // Move in reverse order so the original relative order among
        // text items is preserved at the top of the container.
        for (var j = texts.length - 1; j >= 0; j--) {
            var tf = texts[j];
            if (!tf.locked && !tf.layer.locked) {
                try {
                    tf.move(container, ElementPlacement.PLACEATBEGINNING);
                    movedCount++;
                } catch (e) {
                    // Skip items that cannot be moved (e.g., inside restricted groups)
                }
            }
        }
    }

    function processLayer(layer) {
        // Move direct text frames to the top of this layer
        processContainer(layer);

        // Also bring text frames inside sub-layers to the top of each sub-layer
        for (var k = 0; k < layer.layers.length; k++) {
            processLayer(layer.layers[k]);
        }
    }

    for (var l = 0; l < doc.layers.length; l++) {
        processLayer(doc.layers[l]);
    }

    app.redraw();
    alert("Done. Moved " + movedCount + " text frame(s) to the top of their layers.");
})();