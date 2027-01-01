#target illustrator

(function () {
    function escJson(str) {
        return String(str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n")
            .replace(/\t/g, "\\t");
    }

    function buildJsonResult(ok, msg, logArr) {
        var parts = [];
        var arr = logArr || [];
        for (var i = 0; i < arr.length; i++) {
            parts.push('"' + escJson(arr[i]) + '"');
        }
        var key = ok ? "message" : "error";
        return '{"ok":' + (ok ? "true" : "false") +
            ',"' + key + '":"' + escJson(msg) + '"' +
            ',"log":[' + parts.join(",") + ']}';
    }

    function readPanelPayload() {
        var raw = $.global.VG_PAYLOAD || $.global.panelPayload || $.global.vgPayload || $.global.scriptPayload;
        if (!raw) return null;
        if (typeof raw === "object") return raw;
        if (typeof raw === "string") {
            var s = raw.replace(/^\s+|\s+$/g, "");
            if (!s) return null;
            try {
                if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
                    return JSON.parse(s);
                }
            } catch (e1) {}
            try {
                return eval("(" + s + ")");
            } catch (e2) {}
        }
        return null;
    }

    var payload = readPanelPayload();
    var fromUi = !!(payload && payload._fromHtmlUi && payload.individualColors);

    function fail(msg) {
        if (fromUi) {
            return buildJsonResult(false, msg, [msg]);
        }
        alert(msg);
        return null;
    }

    if (app.documents.length === 0) {
        return fail("Please open a document first.");
    }

    var doc = app.activeDocument;
    var sel = doc.selection;

    if (!sel || sel.length === 0) {
        return fail("Please select at least one graphic or text object.");
    }

    function makeRGBColor(hex) {
        var clean = String(hex || "").replace(/^\s+|\s+$/g, "").replace(/^#/, "");
        if (/^[0-9A-Fa-f]{3}$/.test(clean)) {
            clean =
                clean.charAt(0) + clean.charAt(0) +
                clean.charAt(1) + clean.charAt(1) +
                clean.charAt(2) + clean.charAt(2);
        }
        if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
            throw new Error("Invalid 6-digit hex color: " + hex);
        }
        var rgb = new RGBColor();
        rgb.red = parseInt(clean.substring(0, 2), 16);
        rgb.green = parseInt(clean.substring(2, 4), 16);
        rgb.blue = parseInt(clean.substring(4, 6), 16);
        return rgb;
    }

    var doText = true;
    var textHex = "#BED344";
    var clearTextStroke = true;
    var doFill = true;
    var fillHex = "#545454";
    var doLine = true;
    var lineHex = "#000000";
    var strokeWeightRaw = "0.5";
    var useRoundCapJoin = true;

    if (fromUi) {
        var cfg = payload.individualColors;
        doText = (typeof cfg.applyText === "boolean") ? cfg.applyText : true;
        textHex = (cfg.textHex !== undefined && cfg.textHex !== null) ? String(cfg.textHex) : "#BED344";
        clearTextStroke = (typeof cfg.clearTextStroke === "boolean") ? cfg.clearTextStroke : true;
        doFill = (typeof cfg.applyFill === "boolean") ? cfg.applyFill : true;
        fillHex = (cfg.fillHex !== undefined && cfg.fillHex !== null) ? String(cfg.fillHex) : "#545454";
        doLine = (typeof cfg.applyLine === "boolean") ? cfg.applyLine : true;
        lineHex = (cfg.lineHex !== undefined && cfg.lineHex !== null) ? String(cfg.lineHex) : "#000000";
        strokeWeightRaw = (cfg.strokeWeight !== undefined && cfg.strokeWeight !== null && String(cfg.strokeWeight) !== "")
            ? String(cfg.strokeWeight)
            : "0.5";
        useRoundCapJoin = (typeof cfg.roundCapJoin === "boolean") ? cfg.roundCapJoin : true;
    } else {
        // Standalone fallback dialog if run directly from File > Scripts
        var dlg = new Window("dialog", "Apply Individual RGB Colors");
        dlg.orientation = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.spacing = 10;
        dlg.margins = 16;

        var textPanel = dlg.add("panel", undefined, "Text (Fill Only)");
        textPanel.orientation = "row";
        textPanel.alignChildren = ["left", "center"];
        textPanel.margins = 10;
        var applyTextCb = textPanel.add("checkbox", undefined, "Apply Text Fill");
        applyTextCb.value = true;
        textPanel.add("statictext", undefined, "Hex:");
        var textHexInput = textPanel.add("edittext", undefined, "#BED344");
        textHexInput.characters = 8;
        var clearTextStrokeCb = textPanel.add("checkbox", undefined, "No Text Stroke");
        clearTextStrokeCb.value = true;

        var fillPanel = dlg.add("panel", undefined, "Fill (Closed Shapes Only)");
        fillPanel.orientation = "row";
        fillPanel.alignChildren = ["left", "center"];
        fillPanel.margins = 10;
        var applyFillCb = fillPanel.add("checkbox", undefined, "Apply Fill");
        applyFillCb.value = true;
        fillPanel.add("statictext", undefined, "Hex:");
        var fillHexInput = fillPanel.add("edittext", undefined, "#545454");
        fillHexInput.characters = 8;

        var linePanel = dlg.add("panel", undefined, "Line (Open Paths Only, No Fill)");
        linePanel.orientation = "row";
        linePanel.alignChildren = ["left", "center"];
        linePanel.margins = 10;
        var applyLineCb = linePanel.add("checkbox", undefined, "Apply Line");
        applyLineCb.value = true;
        linePanel.add("statictext", undefined, "Hex:");
        var lineHexInput = linePanel.add("edittext", undefined, "#000000");
        lineHexInput.characters = 8;
        linePanel.add("statictext", undefined, "Weight:");
        var strokeWeightInput = linePanel.add("edittext", undefined, "0.5");
        strokeWeightInput.characters = 5;
        var roundCapJoinCb = linePanel.add("checkbox", undefined, "Round Cap/Join");
        roundCapJoinCb.value = true;

        var btnGroup = dlg.add("group");
        btnGroup.alignment = ["right", "center"];
        btnGroup.add("button", undefined, "Cancel", { name: "cancel" });
        btnGroup.add("button", undefined, "Apply", { name: "ok" });

        if (dlg.show() !== 1) {
            return null;
        }

        doText = applyTextCb.value;
        textHex = textHexInput.text;
        clearTextStroke = clearTextStrokeCb.value;
        doFill = applyFillCb.value;
        fillHex = fillHexInput.text;
        doLine = applyLineCb.value;
        lineHex = lineHexInput.text;
        strokeWeightRaw = strokeWeightInput.text;
        useRoundCapJoin = roundCapJoinCb.value;
    }

    if (!doText && !clearTextStroke && !doFill && !doLine) {
        return fail("Nothing selected to apply. Enable Text, Fill, or Line in Settings.");
    }

    var textColorObj = null;
    var fillColorObj = null;
    var lineColorObj = null;
    var strokeWeightVal = 0.5;
    var noColor = new NoColor();

    try {
        if (doText) {
            textColorObj = makeRGBColor(textHex);
        }
        if (doFill) {
            fillColorObj = makeRGBColor(fillHex);
        }
        if (doLine) {
            lineColorObj = makeRGBColor(lineHex);
            strokeWeightVal = parseFloat(strokeWeightRaw);
            if (isNaN(strokeWeightVal) || strokeWeightVal < 0) {
                throw new Error("Invalid stroke weight: " + strokeWeightRaw);
            }
        }
    } catch (err) {
        return fail(err.message);
    }

    var stats = { text: 0, fill: 0, line: 0 };

    function applyFillOnlyToPath(pathItem) {
        pathItem.filled = true;
        pathItem.fillColor = fillColorObj;
        stats.fill++;
    }

    function applyLineOnlyToPath(pathItem) {
        pathItem.filled = false;
        pathItem.fillColor = noColor;
        pathItem.stroked = true;
        pathItem.strokeColor = lineColorObj;
        pathItem.strokeWidth = strokeWeightVal;
        if (useRoundCapJoin) {
            pathItem.strokeCap = StrokeCap.ROUNDENDCAP;
            pathItem.strokeJoin = StrokeJoin.ROUNDENDJOIN;
        }
        stats.line++;
    }

    function stylePathItem(item) {
        if (!item) return;

        if (item.typename === "PathItem") {
            if (!item.closed) {
                if (doLine) {
                    applyLineOnlyToPath(item);
                }
            } else {
                if (doFill) {
                    applyFillOnlyToPath(item);
                }
            }
        } else if (item.typename === "CompoundPathItem") {
            for (var i = 0; i < item.pathItems.length; i++) {
                stylePathItem(item.pathItems[i]);
            }
        }
    }

    function applyToCharacterAttributes(attrs) {
        if (!attrs) return;
        if (doText) {
            attrs.fillColor = textColorObj;
        }
        if (clearTextStroke) {
            attrs.strokeColor = noColor;
        }
    }

    function styleTextItem(textFrame) {
        var range = textFrame.textRange;
        if (!range) return;

        applyToCharacterAttributes(range.characterAttributes);

        for (var c = 0; c < range.characters.length; c++) {
            applyToCharacterAttributes(range.characters[c].characterAttributes);
        }
        stats.text++;
    }

    function processItem(item) {
        if (!item) return;

        if (item.typename === "GroupItem") {
            for (var i = 0; i < item.pageItems.length; i++) {
                processItem(item.pageItems[i]);
            }
        } else if (item.typename === "TextFrame") {
            styleTextItem(item);
        } else if (item.typename === "CompoundPathItem" || item.typename === "PathItem") {
            stylePathItem(item);
        }
    }

    try {
        for (var i = 0; i < sel.length; i++) {
            processItem(sel[i]);
        }
        app.redraw();
    } catch (runErr) {
        return fail("Failed to apply colors: " + runErr.message);
    }

    var summary = "Updated " + stats.text + " text, " + stats.fill + " closed shape(s), " + stats.line + " open path(s).";
    var log = [summary];
    if (doText) log.push("Text fill: " + textHex.toUpperCase() + (clearTextStroke ? " (no stroke)" : ""));
    else if (clearTextStroke) log.push("Text stroke cleared");
    if (doFill) log.push("Closed fill: " + fillHex.toUpperCase());
    if (doLine) log.push("Open line: " + lineHex.toUpperCase() + ", " + strokeWeightVal + " pt" + (useRoundCapJoin ? ", round cap/join" : ""));

    return buildJsonResult(true, summary, log);
})();
