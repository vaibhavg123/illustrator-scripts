
#target illustrator

(function () {

    // =================================
    // USER SETTINGS
    // =================================

    var SETTINGS = {
        enableBackground: true,
        enableStroke: false,

        backgroundColor: "#FFF3D6",
        strokeColor: "#000000",

        padding: 5,
        strokeWidth: 1
    };

    // =================================
    // UNIVERSAL COLOR FUNCTION
    // =================================

    function hexToRGB(hex) {
        hex = hex.replace("#", "");

        var color = new RGBColor();
        color.red = parseInt(hex.substring(0, 2), 16);
        color.green = parseInt(hex.substring(2, 4), 16);
        color.blue = parseInt(hex.substring(4, 6), 16);

        return color;
    }

    // =================================
    // MAIN FUNCTION
    // =================================

    function addTextBackground(text, settings) {

        var bounds = text.visibleBounds;

        var padding = settings.padding;

        var left = bounds[0] - padding;
        var top = bounds[1] + padding;
        var right = bounds[2] + padding;
        var bottom = bounds[3] - padding;

        var parent = text.parent;

        var rect = parent.pathItems.rectangle(
            top,
            left,
            right - left,
            top - bottom
        );

        // Background ON / OFF
        rect.filled = settings.enableBackground;

        if (settings.enableBackground) {
            rect.fillColor = hexToRGB(
                settings.backgroundColor
            );
        }

        // Stroke ON / OFF
        rect.stroked = settings.enableStroke;

        if (settings.enableStroke) {
            rect.strokeColor = hexToRGB(
                settings.strokeColor
            );

            rect.strokeWidth = settings.strokeWidth;
        }

        // Put rectangle below text
        rect.move(text, ElementPlacement.PLACEAFTER);

        return rect;
    }

    // =================================
    // EXECUTION
    // =================================

    if (app.documents.length === 0) {
        alert("Open an Illustrator document first.");
        return;
    }

    var doc = app.activeDocument;

    if (doc.selection.length !== 1 ||
        doc.selection[0].typename !== "TextFrame") {
        alert("Please select one text object.");
        return;
    }

    addTextBackground(doc.selection[0], SETTINGS);

    doc.selection = null;

    alert("Text background created successfully!");

})();
