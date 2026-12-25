#target illustrator
// center_text.jsx
(function () {
    var STEP = "loading";
    function json(ok, text) {
        var e = String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ");
        return '{"ok":' + ok + ',"message":"' + e + '","error":"' + (ok ? "" : e) + '","log":["' + e + '"]}';
    }
    function fail(text) {
        if (typeof alert === "function") alert(text);
        return json(false, text);
    }
    function main() {
    if (!app.documents.length) return fail("Open a document first.");
    var doc = app.activeDocument, T0 = new Date().getTime();

    function secs() { return ((new Date().getTime() - T0) / 1000).toFixed(1) + "s"; }
    function result(text) {
        var e = String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ");
        $.writeln(text);
        if (typeof alert === "function") alert(text);
        return '{"ok":true,"message":"' + e + '","log":["' + e + '"]}';
    }
    var layerState = [];
    function unlockLayers(layers) {
        for (var i = 0; i < layers.length; i++) {
            var l = layers[i];
            layerState.push([l, l.locked, l.visible]);
            l.locked = false; l.visible = true;
            unlockLayers(l.layers);
        }
    }
    function restoreLayers() {
        for (var i = layerState.length - 1; i >= 0; i--) {
            try { layerState[i][0].visible = layerState[i][2]; layerState[i][0].locked = layerState[i][1]; } catch (e) {}
        }
    }
    // outline view redraws far less on path-heavy files (menu command is a toggle)
    function toggleOutline() { try { app.executeMenuCommand("preview"); } catch (e) {} }
    function allText() {   // flat list: no walking through graphic groups
        var c = doc.textFrames, out = [], i, n = c.length;
        for (i = 0; i < n; i++) out.push(c[i]);
        return out;
    }
    var done = 0, already = 0, failed = 0;
    try {
        unlockLayers(doc.layers);
        var all = allText();
        for (var i = 0; i < all.length; i++) {
            try {
                var tf = all[i], tr = tf.textRange;
                if (tr.justification === Justification.CENTER) { already++; continue; }
                var lk = tf.locked;
                if (lk) tf.locked = false;
                var pos = tf.position;
                tr.justification = Justification.CENTER;
                tf.position = pos;
                if (lk) tf.locked = true;
                done++;
            } catch (e) { failed++; }
        }
    } finally {
        restoreLayers();
    }
    return result("Centered " + done + ", already centered " + already + ", failed " + failed + " in " + secs());
    }
    try { return main(); }
    catch (err) { return fail("Script error at step '" + STEP + "', line " + err.line + ": " + err.message); }
})();
