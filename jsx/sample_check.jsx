#target illustrator
//@include "_panel_bridge.jsx"

(function () {
    var payload = VGBridge.readPayload();
    var steps = (typeof payload.steps === "number" && payload.steps > 0) ? payload.steps : 4;

    if (app.documents.length === 0) {
        return VGBridge.respondError("Open an Illustrator document before running Sample Check.");
    }

    var loader = VGBridge.createLoader("Sample Layer Check", steps);
    var doc = app.activeDocument;
    var visibleLayers = 0;

    for (var i = 1; i <= steps; i++) {
        loader.update(i, steps, "Step " + i + "/" + steps + ": Inspecting document...");
        var t = new Date().getTime();
        while (new Date().getTime() - t < 100) {}
    }

    for (var l = 0; l < doc.layers.length; l++) {
        if (doc.layers[l].visible) visibleLayers++;
    }

    loader.close();

    var summary =
        "Checked '" + doc.name + "' — " +
        visibleLayers + "/" + doc.layers.length + " visible layers, " +
        doc.pageItems.length + " page items.";

    return VGBridge.respondSuccess(summary, {
        document: doc.name,
        visibleLayers: visibleLayers,
        totalLayers: doc.layers.length,
        pageItems: doc.pageItems.length
    });
})();
