#target illustrator

function extractNumbersFromMainLayers() {
    if (app.documents.length === 0) {
        alert("Please open an Illustrator document first.");
        return;
    }

    var doc = app.activeDocument;

    // Ensure the document has been saved to disk and has a .svg extension
    if (!doc.fullName || !/\.svg$/i.test(doc.name)) {
        alert("This script only runs on saved .svg files.");
        return;
    }

    var layers = doc.layers;
    var modifiedCount = 0;

    // Loop through main (top-level) layers only
    for (var i = 0; i < layers.length; i++) {
        var layer = layers[i];
        var currentName = layer.name;

        // Exception check: Keep "100 FIRST FLOOR" or "200 SECOND FLOOR" unchanged
        if (currentName.indexOf("100 FIRST FLOOR") !== -1 || currentName.indexOf("200 SECOND FLOOR") !== -1) {
            continue; // Skip this layer
        }

        // Use Regex to find numbers in the layer name
        var numberMatch = currentName.match(/\d+/);

        if (numberMatch) {
            // If numbers are found (e.g. "203"), rename the layer to just that number
            layer.name = numberMatch[0];
            modifiedCount++;
        }
    }

    alert("Done! Extracted numbers for " + modifiedCount + " main layer(s). Exceptions were preserved.");
}

// Run the function
extractNumbersFromMainLayers();
