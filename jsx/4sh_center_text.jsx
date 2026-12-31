#target illustrator
// center_text.jsx - center-justifies all text without moving it. Run until remaining = 0.
(function () {
    var CFG = {
        BATCH_SIZE: 300,      // max texts changed per run
        MAX_SECONDS: 20,      // max time spent changing per run
        SHOW_ALERT: true,     // false once the panel repeats runs by itself
        MAX_LEN: 80,
        MAX_DIST: 120         // split label pairing distance (pt)
    };
    var STEP = "start";

    function esc(s) { return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " "); }
    function reply(ok, text, remaining, progressed) {
        if (CFG.SHOW_ALERT && typeof alert === "function") alert(text);
        return '{"ok":' + ok + ',"remaining":' + (remaining || 0) + ',"progressed":' + (progressed || 0) +
            ',"message":"' + esc(text) + '","error":"' + (ok ? "" : esc(text)) + '","log":["' + esc(text) + '"]}';
    }

    function main() {
        if (!app.documents.length) return reply(false, "Open a document first.");
        var doc = app.activeDocument, coll = doc.textFrames, total = coll.length;
        var changed = 0, failed = 0, remaining = 0, i, states = [], start = new Date().getTime();
        function unlock(set) {
            for (var n = 0; n < set.length; n++) {
                states.push([set[n], set[n].locked, set[n].visible]);
                set[n].locked = false; set[n].visible = true;
                unlock(set[n].layers);
            }
        }
        STEP = "centering";
        try {
            unlock(doc.layers);
            for (i = 0; i < total; i++) {
                if (changed >= CFG.BATCH_SIZE || new Date().getTime() - start > CFG.MAX_SECONDS * 1000) { remaining = total - i; break; }
                try {
                    var tf = coll[i], tr = tf.textRange;
                    if (tr.justification === Justification.CENTER) continue;
                    var lk = tf.locked;
                    if (lk) tf.locked = false;
                    var pos = tf.position;
                    tr.justification = Justification.CENTER;
                    tf.position = pos;
                    if (lk) tf.locked = true;
                    changed++;
                } catch (e) { failed++; }
            }
        } finally {
            for (i = states.length - 1; i >= 0; i--) {
                try { states[i][0].visible = states[i][2]; states[i][0].locked = states[i][1]; } catch (e2) {}
            }
        }
        var summary = (remaining && changed ? "Batch done - run again. " : "Finished. ") + "Centered " + changed +
            ", failed " + failed + ", unchecked " + remaining + " | " + ((new Date().getTime() - start) / 1000).toFixed(1) + "s";
        return reply(true, summary, remaining, changed);
    }

    try { return main(); }
    catch (err) { return reply(false, "Script error at step '" + STEP + "', line " + err.line + ": " + err.message); }
})();
