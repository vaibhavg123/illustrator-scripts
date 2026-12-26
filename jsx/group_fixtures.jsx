#target illustrator
// jsx/group_fixtures.jsx
// Groups touching/nearby loose paths on fixture layers (TOILET, Sink)
// into one individual <Group> per fixture after DXF import.

(function () {
    if (app.documents.length === 0) {
        alert("Open a document first.");
        return '{"ok":false,"message":"Open a document first."}';
    }

    var doc = app.activeDocument;
    var TARGET_LAYERS = ["TOILET", "Sink"]; // Add more layer names here if needed
    var PAD = 2.0; // Points of tolerance around each path's bounding box

    function overlaps(a, b, pad) {
        // Illustrator bounds: [left, top, right, bottom] (top > bottom)
        return !(
            (a[2] + pad < b[0]) ||
            (b[2] + pad < a[0]) ||
            (a[3] - pad > b[1]) ||
            (b[3] - pad > a[1])
        );
    }

    function findLayer(layers, name) {
        var target = name.toUpperCase();
        for (var i = 0; i < layers.length; i++) {
            if (layers[i].name.toUpperCase() === target) return layers[i];
            if (layers[i].layers.length) {
                var sub = findLayer(layers[i].layers, name);
                if (sub) return sub;
            }
        }
        return null;
    }

    var totalGroups = 0;
    var summary = [];

    for (var L = 0; L < TARGET_LAYERS.length; L++) {
        var lay = findLayer(doc.layers, TARGET_LAYERS[L]);
        if (!lay) continue;

        var wasLocked = lay.locked;
        var wasVisible = lay.visible;
        lay.locked = false;
        lay.visible = true;

        var items = [];
        var bounds = [];
        for (var i = 0; i < lay.pageItems.length; i++) {
            var it = lay.pageItems[i];
            items.push(it);
            bounds.push(it.geometricBounds);
        }

        var visited = [];
        var layGroups = 0;

        for (var a = 0; a < items.length; a++) {
            if (visited[a]) continue;
            visited[a] = true;

            var queue = [a];
            var cluster = [a];

            while (queue.length > 0) {
                var cur = queue.shift();
                for (var b = 0; b < items.length; b++) {
                    if (visited[b]) continue;
                    if (overlaps(bounds[cur], bounds[b], PAD)) {
                        visited[b] = true;
                        queue.push(b);
                        cluster.push(b);
                    }
                }
            }

            if (cluster.length > 1) {
                var grp = lay.groupItems.add();
                for (var c = 0; c < cluster.length; c++) {
                    try {
                        items[cluster[c]].move(grp, ElementPlacement.PLACEATEND);
                    } catch (e) {}
                }
                layGroups++;
                totalGroups++;
            }
        }

        lay.visible = wasVisible;
        lay.locked = wasLocked;
        summary.push(lay.name + ": " + layGroups + " group(s)");
    }

    var msg = totalGroups > 0
        ? "Grouped fixtures -> " + summary.join(", ")
        : "No loose fixture paths found on TOILET / Sink layers.";

    return '{"ok":true,"message":"' + msg + '","log":["' + msg + '"]}';
})();
