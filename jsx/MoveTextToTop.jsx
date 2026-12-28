#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open a document first.");
        return;
    }

    var doc = app.activeDocument;
    if (!doc.selection || doc.selection.length === 0) {
        alert("Please select at least one object or text frame.");
        return;
    }

    var layers = [];
    for (var i = 0; i < doc.layers.length; i++) {
        if (!doc.layers[i].locked && doc.layers[i].visible) {
            layers.push(doc.layers[i]);
        }
    }

    if (layers.length === 0) {
        alert("No unlocked, visible layers found.");
        return;
    }

    var dlg = new Window("dialog", "Move Selection to Layer (Paste in Place)");
    dlg.orientation = "column";
    dlg.alignChildren = ["fill", "top"];
    dlg.preferredSize.width = 320;

    dlg.add("statictext", undefined, "Target layer:");
    var ddl = dlg.add("dropdownlist", undefined, []);
    var defaultIdx = 0;
    for (var j = 0; j < layers.length; j++) {
        ddl.add("item", layers[j].name);
        if (layers[j] === doc.activeLayer) {
            defaultIdx = j;
        }
    }
    ddl.selection = ddl.items[defaultIdx];

    var chkTextTop = dlg.add("checkbox", undefined, "Move text frames on target layer to top");
    chkTextTop.value = true;

    var btns = dlg.add("group");
    btns.alignment = ["right", "center"];
    btns.add("button", undefined, "Cancel", { name: "cancel" });
    btns.add("button", undefined, "Move", { name: "ok" });

    if (dlg.show() !== 1 || !ddl.selection) {
        return;
    }

    var targetLayer = layers[ddl.selection.index];

    try {
        app.executeMenuCommand("cut");
        doc.activeLayer = targetLayer;
        app.executeMenuCommand("pasteInPlace");
    } catch (eCmd) {
        alert("Cut / Paste in Place failed: " + eCmd);
        return;
    }

    if (chkTextTop.value) {
        for (var t = targetLayer.textFrames.length - 1; t >= 0; t--) {
            var tf = targetLayer.textFrames[t];
            if (!tf || tf.locked || tf.hidden) {
                continue;
            }
            try {
                tf.zOrder(ZOrderMethod.BRINGTOFRONT);
            } catch (eZ) {}
        }
    }
})();
