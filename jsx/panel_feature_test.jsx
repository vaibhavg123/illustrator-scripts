#target illustrator
/*
  panel_feature_test.jsx
  Tests loader/progress UI, JSON return to VGTools.runScript,
  optional native alert(), success stats, warnings, and errors.
*/
(function () {
    function toJson(obj) {
        if (typeof JSON !== "undefined" && JSON && typeof JSON.stringify === "function") {
            return JSON.stringify(obj);
        }
        function esc(s) {
            return String(s)
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"')
                .replace(/\r/g, "\\r")
                .replace(/\n/g, "\\n");
        }
        if (obj === null || obj === undefined) return "null";
        if (typeof obj === "boolean" || typeof obj === "number") return String(obj);
        if (typeof obj === "string") return '"' + esc(obj) + '"';
        if (obj instanceof Array) {
            var arr = [];
            for (var i = 0; i < obj.length; i++) arr.push(toJson(obj[i]));
            return "[" + arr.join(",") + "]";
        }
        if (typeof obj === "object") {
            var pairs = [];
            for (var k in obj) {
                if (obj.hasOwnProperty(k) && typeof obj[k] !== "function") {
                    pairs.push('"' + esc(k) + '":' + toJson(obj[k]));
                }
            }
            return "{" + pairs.join(",") + "}";
        }
        return "null";
    }

    var payload = {};
    try {
        if (typeof __VG_PAYLOAD__ !== "undefined" && __VG_PAYLOAD__) {
            payload = __VG_PAYLOAD__;
        } else if (typeof arguments !== "undefined" && arguments.length > 0 && arguments[0]) {
            payload = (typeof arguments[0] === "string") ? eval("(" + arguments[0] + ")") : arguments[0];
        }
    } catch (e) {}

    var mode = payload.mode || "success";
    var steps = (typeof payload.steps === "number" && payload.steps > 0) ? payload.steps : 5;
    var showAlert = !!payload.showAlert;

    if (mode === "error") {
        return toJson({
            ok: false,
            error: "Simulated JSX error from panel_feature_test.jsx (mode='error')."
        });
    }

    var win = null, lbl = null, bar = null;
    try {
        win = new Window("palette", "Panel Feature Test");
        win.orientation = "column";
        win.alignChildren = "fill";
        lbl = win.add("statictext", undefined, "Initializing test...");
        lbl.preferredSize = [360, 20];
        bar = win.add("progressbar", undefined, 0, steps);
        bar.preferredSize = [360, 12];
        win.show();
        win.update();
    } catch (e) {
        win = null;
    }

    var completedSteps = 0;
    for (var s = 1; s <= steps; s++) {
        if (win) {
            try {
                lbl.text = "Running test step " + s + " of " + steps + "...";
                bar.value = s;
                win.update();
            } catch (e) {}
        }
        // Light busy-wait so the loader/progress bar is visible
        var startWait = new Date().getTime();
        while (new Date().getTime() - startWait < 120) {}
        completedSteps = s;

        if (mode === "cancel" && s === Math.ceil(steps / 2)) {
            if (win) { try { win.close(); } catch (e) {} }
            return toJson({
                ok: false,
                cancelled: true,
                completedSteps: completedSteps,
                error: "Test stopped mid-run at step " + completedSteps + " (mode='cancel')."
            });
        }
    }

    if (win) {
        try { win.close(); } catch (e) {}
    }

    var docName = "(no open document)";
    var layerCount = 0;
    var itemCount = 0;
    try {
        if (app.documents.length > 0) {
            var doc = app.activeDocument;
            docName = doc.name;
            layerCount = doc.layers.length;
            itemCount = doc.pageItems.length;
        }
    } catch (e) {}

    var msg = "Completed " + completedSteps + "/" + steps + " steps on '" + docName + "' (" + layerCount + " layers, " + itemCount + " items).";

    if (showAlert) {
        try {
            alert("Panel Feature Test Alert\n\n" + msg);
        } catch (e) {}
    }

    return toJson({
        ok: true,
        mode: mode,
        stepsCompleted: completedSteps,
        totalSteps: steps,
        alertShown: showAlert,
        documentName: docName,
        layerCount: layerCount,
        itemCount: itemCount,
        message: msg
    });
})();
