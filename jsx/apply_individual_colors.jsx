#target illustrator

(function () {
    function escJson(str) {
        return String(str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\b/g, "\\b")
            .replace(/\f/g, "\\f")
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n")
            .replace(/\t/g, "\\t")
            .replace(/[\x00-\x1F]/g, function (ch) {
                var hex = ch.charCodeAt(0).toString(16);
                return "\\u" + ("0000" + hex).slice(-4);
            });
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

    function trimStr(val) {
        return String(val === undefined || val === null ? "" : val).replace(/^\s+|\s+$/g, "");
    }

    function parseJsonObject(raw) {
        var cur = raw;
        for (var attempt = 0; attempt < 2; attempt++) {
            if (!cur) return null;
            if (typeof cur === "object") return cur;
            if (typeof cur !== "string") return null;

            var s = trimStr(cur);
            if (!s) return null;

            var parsed = null;
            var ok = false;

            try {
                if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
                    parsed = JSON.parse(s);
                    ok = true;
                }
            } catch (e1) {}

            if (!ok) {
                try {
                    parsed = eval("(" + s + ")");
                    ok = true;
                } catch (e2) {
                    return null;
                }
            }

            if (parsed && typeof parsed === "object") return parsed;
            if (typeof parsed === "string") {
                cur = parsed;
                continue;
            }
            return null;
        }
        return null;
    }

    function readPanelPayload() {
        var raw = $.global.VG_PAYLOAD || $.global.panelPayload || $.global.vgPayload || $.global.scriptPayload;
        return parseJsonObject(raw);
    }

    function readPanelSettingsWithSource() {
        // 1. Live in-memory object synced from Settings tab input boxes
        var live = parseJsonObject($.global.VG_INDIVIDUAL_COLORS);
        if (live) {
            return { cfg: live, source: "Settings tab (live inputs)" };
        }

        // 2. Fallback to VG_PAYLOAD.individualColors pushed by panel button click
        var payload = readPanelPayload();
        if (payload && payload.individualColors) {
            var fromPayload = parseJsonObject(payload.individualColors);
            if (fromPayload) {
                return { cfg: fromPayload, source: "Settings tab (payload)" };
            }
        }

        return null;
    }

    function mergeObjects(base, overrides) {
        var out = {};
        var hasOwn = Object.prototype.hasOwnProperty;
        var k;
        if (base && typeof base === "object") {
            for (k in base) {
                if (hasOwn.call(base, k)) {
                    out[k] = base[k];
                }
            }
        }
        if (overrides && typeof overrides === "object") {
            for (k in overrides) {
                if (hasOwn.call(overrides, k) && overrides[k] !== undefined) {
                    out[k] = overrides[k];
                }
            }
        }
        return out;
    }

    function normalizeHex(hex) {
        var clean = trimStr(hex).replace(/^#/, "");
        if (/^[0-9A-Fa-f]{3}$/.test(clean)) {
            clean =
                clean.charAt(0) + clean.charAt(0) +
                clean.charAt(1) + clean.charAt(1) +
                clean.charAt(2) + clean.charAt(2);
        }
        if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
            throw new Error("Invalid 6-digit hex color in Settings tab: " + hex);
        }
        return "#" + clean.toUpperCase();
    }

    function makeRGBColor(hex) {
        var norm = normalizeHex(hex);
        var clean = norm.substring(1);
        var rgb = new RGBColor();
        rgb.red = parseInt(clean.substring(0, 2), 16);
        rgb.green = parseInt(clean.substring(2, 4), 16);
        rgb.blue = parseInt(clean.substring(4, 6), 16);
        return { color: rgb, hex: norm };
    }

    function requireBool(cfg, key) {
        var v = cfg[key];
        if (typeof v === "boolean") return v;
        if (typeof v === "string") {
            var s = trimStr(v).toLowerCase();
            if (s === "true") return true;
            if (s === "false") return false;
        }
        throw new Error("Missing or invalid setting '" + key + "'. Open the panel Settings tab and check Individual RGB colors.");
    }

    function isLockedOrHidden(item) {
        try {
            return !!(item.locked || item.hidden);
        } catch (e) {
            return false;
        }
    }

    function isGuideOrClipping(item) {
        try {
            return !!(item.guides || item.clipping);
        } catch (e) {
            return false;
        }
    }

    function isCompoundClipping(cp) {
        for (var i = 0; i < cp.pathItems.length; i++) {
            try {
                if (cp.pathItems[i].clipping) return true;
            } catch (e) {}
        }
        return false;
    }

    function hasVisibleFill(pathItem) {
        try {
            if (!pathItem || !pathItem.filled) return false;
            if (!pathItem.fillColor || pathItem.fillColor.typename === "NoColor") return false;
            return true;
        } catch (e) {
            return false;
        }
    }

    function hasVisibleStroke(pathItem) {
        try {
            if (!pathItem || !pathItem.stroked) return false;
            if (!pathItem.strokeColor || pathItem.strokeColor.typename === "NoColor") return false;
            return pathItem.strokeWidth > 0;
        } catch (e) {
            return false;
        }
    }

    function isSinglePageItem(obj) {
        return obj && (
            obj.typename === "GroupItem" ||
            obj.typename === "TextFrame" ||
            obj.typename === "PathItem" ||
            obj.typename === "CompoundPathItem"
        );
    }

    function failResult(msg) {
        return { ok: false, error: msg, message: msg, log: [msg], stats: null };
    }

    /**
     * Universal function to apply Individual RGB Colors from panel Settings tab inputs.
     * Detects fill paths vs. line paths by actual fill/stroke state (not open/closed).
     *
     * @param {Array|PageItem|PageItems|TextRange} [targets]         Optional items; defaults to doc.selection.
     * @param {Object}                             [overrideOptions] Optional partial overrides merged over Settings values.
     * @returns {{ok:boolean, message:string, error?:string, log:string[], stats:Object|null}}
     */
    function applyIndividualColors(targets, overrideOptions) {
        if (app.documents.length === 0) {
            return failResult("Please open a document first.");
        }

        var doc = app.activeDocument;
        var rawTargets = targets ? targets : doc.selection;
        var items = [];
        var activeTextRange = null;

        if (!rawTargets) {
            return failResult("Please select at least one graphic or text object.");
        } else if (rawTargets.typename === "TextRange") {
            if (!rawTargets.characters || rawTargets.characters.length === 0) {
                return failResult("Please select text characters or at least one graphic or text object.");
            }
            activeTextRange = rawTargets;
        } else if (isSinglePageItem(rawTargets)) {
            items.push(rawTargets);
        } else if (typeof rawTargets.length === "number") {
            if (rawTargets.length === 0) {
                return failResult(targets ? "No target objects provided." : "Please select at least one graphic or text object.");
            }
            for (var s = 0; s < rawTargets.length; s++) {
                if (rawTargets[s]) {
                    items.push(rawTargets[s]);
                }
            }
            if (items.length === 0) {
                return failResult("Please select at least one graphic or text object.");
            }
        } else {
            return failResult("Invalid target passed to VG_applyIndividualColors.");
        }

        var settingsPack = readPanelSettingsWithSource();
        if (!settingsPack || !settingsPack.cfg) {
            return failResult("No Individual RGB Colors settings found. Open the panel Settings tab first.");
        }

        var cfg = mergeObjects(settingsPack.cfg, overrideOptions);

        var doText, clearTextStroke, doFill, doLine, useRoundCapJoin;
        var textColorPack = null;
        var fillColorPack = null;
        var lineColorPack = null;
        var strokeWeightVal = 0;
        var noColor = new NoColor();

        try {
            doText = requireBool(cfg, "applyText");
            clearTextStroke = requireBool(cfg, "clearTextStroke");
            doFill = requireBool(cfg, "applyFill");
            doLine = requireBool(cfg, "applyLine");
            useRoundCapJoin = requireBool(cfg, "roundCapJoin");

            if (!doText && !clearTextStroke && !doFill && !doLine) {
                return failResult("Nothing enabled to apply. Check Text, Fill, or Line in the Settings tab.");
            }

            if (doText) {
                textColorPack = makeRGBColor(cfg.textHex);
            }
            if (doFill) {
                fillColorPack = makeRGBColor(cfg.fillHex);
            }
            if (doLine) {
                lineColorPack = makeRGBColor(cfg.lineHex);
                var weightStr = trimStr(cfg.strokeWeight);
                if (!weightStr) {
                    throw new Error("Missing stroke weight in Settings tab.");
                }
                if (!/^(\d+(\.\d+)?|\.\d+)$/.test(weightStr)) {
                    throw new Error("Invalid stroke weight in Settings tab: " + cfg.strokeWeight);
                }
                strokeWeightVal = parseFloat(weightStr);
                if (isNaN(strokeWeightVal) || !isFinite(strokeWeightVal) || strokeWeightVal < 0) {
                    throw new Error("Invalid stroke weight in Settings tab: " + cfg.strokeWeight);
                }
            }
        } catch (cfgErr) {
            return failResult(cfgErr.message);
        }

        var stats = {
            text: 0,
            fill: 0,
            line: 0,
            both: 0,
            skipped: 0,
            skippedMaskGuide: 0,
            skippedNoPaint: 0
        };

        function setFillProperties(pathItem) {
            pathItem.filled = true;
            pathItem.fillColor = fillColorPack.color;
        }

        function setLineProperties(pathItem, clearFill) {
            if (clearFill) {
                pathItem.filled = false;
                pathItem.fillColor = noColor;
            }
            pathItem.stroked = true;
            pathItem.strokeColor = lineColorPack.color;
            pathItem.strokeWidth = strokeWeightVal;
            if (useRoundCapJoin) {
                pathItem.strokeCap = StrokeCap.ROUNDENDCAP;
                pathItem.strokeJoin = StrokeJoin.ROUNDENDJOIN;
            }
        }

        function applySinglePath(pathItem) {
            if (isGuideOrClipping(pathItem)) {
                stats.skippedMaskGuide++;
                return;
            }

            var hasF = hasVisibleFill(pathItem);
            var hasS = hasVisibleStroke(pathItem);

            if (!hasF && !hasS) {
                stats.skippedNoPaint++;
                return;
            }

            if (hasF && !hasS) {
                // Fill-only path (open or closed)
                if (doFill) {
                    setFillProperties(pathItem);
                    stats.fill++;
                }
            } else if (!hasF && hasS) {
                // Line-only path (open or closed)
                if (doLine) {
                    setLineProperties(pathItem, true);
                    stats.line++;
                }
            } else {
                // Path has BOTH fill and stroke -> update enabled properties without removing fill
                var didFill = false;
                var didLine = false;
                if (doFill) {
                    setFillProperties(pathItem);
                    didFill = true;
                }
                if (doLine) {
                    setLineProperties(pathItem, false);
                    didLine = true;
                }
                if (didFill && didLine) stats.both++;
                else if (didFill) stats.fill++;
                else if (didLine) stats.line++;
            }
        }

        function applyCompoundPath(cp) {
            if (!cp || !cp.pathItems || cp.pathItems.length === 0) return;
            if (isCompoundClipping(cp)) {
                stats.skippedMaskGuide++;
                return;
            }

            var hasF = false;
            var hasS = false;
            var validSubPaths = [];

            for (var i = 0; i < cp.pathItems.length; i++) {
                var sub = cp.pathItems[i];
                if (!sub || sub.typename !== "PathItem") continue;
                if (isGuideOrClipping(sub)) {
                    stats.skippedMaskGuide++;
                    continue;
                }
                if (isLockedOrHidden(sub)) {
                    stats.skipped++;
                    continue;
                }
                if (hasVisibleFill(sub)) hasF = true;
                if (hasVisibleStroke(sub)) hasS = true;
                validSubPaths.push(sub);
            }

            if (validSubPaths.length === 0) return;

            if (!hasF && !hasS) {
                stats.skippedNoPaint++;
                return;
            }

            var didFill = false;
            var didLine = false;

            if (hasF && !hasS) {
                if (doFill) {
                    for (var f = 0; f < validSubPaths.length; f++) {
                        setFillProperties(validSubPaths[f]);
                    }
                    didFill = true;
                }
            } else if (!hasF && hasS) {
                if (doLine) {
                    for (var l = 0; l < validSubPaths.length; l++) {
                        setLineProperties(validSubPaths[l], true);
                    }
                    didLine = true;
                }
            } else {
                for (var b = 0; b < validSubPaths.length; b++) {
                    if (doFill) {
                        setFillProperties(validSubPaths[b]);
                        didFill = true;
                    }
                    if (doLine) {
                        setLineProperties(validSubPaths[b], false);
                        didLine = true;
                    }
                }
            }

            if (didFill && didLine) stats.both++;
            else if (didFill) stats.fill++;
            else if (didLine) stats.line++;
        }

        function applyToCharacterAttributes(attrs) {
            if (!attrs) return;
            if (doText) {
                attrs.fillColor = textColorPack.color;
            }
            if (clearTextStroke) {
                attrs.strokeColor = noColor;
            }
        }

        function styleTextRange(range) {
            if (!range) return;
            applyToCharacterAttributes(range.characterAttributes);
            if (range.characters && range.characters.length > 0) {
                for (var c = 0; c < range.characters.length; c++) {
                    applyToCharacterAttributes(range.characters[c].characterAttributes);
                }
            }
            stats.text++;
        }

        function styleTextItem(textFrame) {
            styleTextRange(textFrame.textRange);
        }

        function processItem(item) {
            if (!item) return;
            if (isLockedOrHidden(item)) {
                stats.skipped++;
                return;
            }

            if (item.typename === "GroupItem") {
                for (var i = 0; i < item.pageItems.length; i++) {
                    processItem(item.pageItems[i]);
                }
            } else if (item.typename === "TextFrame") {
                styleTextItem(item);
            } else if (item.typename === "CompoundPathItem") {
                applyCompoundPath(item);
            } else if (item.typename === "PathItem") {
                applySinglePath(item);
            }
        }

        try {
            if (activeTextRange) {
                styleTextRange(activeTextRange);
            } else {
                for (var i = 0; i < items.length; i++) {
                    processItem(items[i]);
                }
            }
            app.redraw();
        } catch (runErr) {
            return failResult("Failed to apply colors: " + runErr.message);
        }

        var summary =
            "Updated " + stats.text + " text, " +
            stats.fill + " fill path(s), " +
            stats.line + " line path(s)" +
            (stats.both > 0 ? ", " + stats.both + " fill+line path(s)" : "") + ".";

        var log = [
            summary,
            "Source: " + settingsPack.source
        ];
        if (doText) log.push("Text fill: " + textColorPack.hex + (clearTextStroke ? " (no stroke)" : ""));
        else if (clearTextStroke) log.push("Text stroke cleared");
        if (doFill) log.push("Fill paths: " + fillColorPack.hex);
        if (doLine) log.push("Line paths: " + lineColorPack.hex + ", " + strokeWeightVal + " pt" + (useRoundCapJoin ? ", round cap/join" : ""));
        if (stats.skipped > 0) log.push("Skipped locked/hidden: " + stats.skipped);
        if (stats.skippedMaskGuide > 0) log.push("Skipped guides/clip masks: " + stats.skippedMaskGuide);
        if (stats.skippedNoPaint > 0) log.push("Skipped invisible (no fill/stroke): " + stats.skippedNoPaint);

        return { ok: true, message: summary, log: log, stats: stats };
    }

    $.global.VG_applyIndividualColors = applyIndividualColors;
    $.global.applyIndividualColors = applyIndividualColors;

    if ($.global.VG_LOAD_ONLY) {
        $.global.VG_LOAD_ONLY = false;
        return buildJsonResult(true, "VG_applyIndividualColors loaded.", []);
    }

    var payload = readPanelPayload();
    var fromUi = !!(payload && payload._fromHtmlUi);
    var res = applyIndividualColors();

    if (!res.ok && !fromUi) {
        alert(res.error);
    }

    return buildJsonResult(res.ok, res.ok ? res.message : res.error, res.log);
})();
