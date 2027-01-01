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

    function parseJsonObject(raw) {
        if (!raw) return null;
        if (typeof raw === "object") return raw;
        if (typeof raw !== "string") return null;
        var s = raw.replace(/^\s+|\s+$/g, "");
        if (!s) return null;
        try {
            if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
                var parsed = JSON.parse(s);
                return (parsed && typeof parsed === "object") ? parsed : null;
            }
        } catch (e1) {}
        try {
            var evaled = eval("(" + s + ")");
            return (evaled && typeof evaled === "object") ? evaled : null;
        } catch (e2) {}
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

        // 2. Fallback to current VG_PAYLOAD.individualColors pushed by panel button click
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
        var k;
        if (base && typeof base === "object") {
            for (k in base) {
                if (base.hasOwnProperty(k)) {
                    out[k] = base[k];
                }
            }
        }
        if (overrides && typeof overrides === "object") {
            for (k in overrides) {
                if (overrides.hasOwnProperty(k) && overrides[k] !== undefined) {
                    out[k] = overrides[k];
                }
            }
        }
        return out;
    }

    function normalizeHex(hex) {
        var clean = String(hex === undefined || hex === null ? "" : hex)
            .replace(/^\s+|\s+$/g, "")
            .replace(/^#/, "");
        if (/^[0-9A-Fa-f]{3}$/.test(clean)) {
            clean =
                clean.charAt(0) + clean.charAt(0) +
                clean.charAt(1) + clean.charAt(1) +
                clean.charAt(2) + clean.charAt(2);
        }
        if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
            throw new Error("Invalid hex color in Settings tab: " + hex);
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
        if (typeof cfg[key] !== "boolean") {
            throw new Error("Missing setting '" + key + "'. Open the panel Settings tab and check Individual RGB colors.");
        }
        return cfg[key];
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
     *
     * @param {Array|PageItem|PageItems} [targets]         Optional items; defaults to doc.selection.
     * @param {Object}                   [overrideOptions] Optional partial overrides merged over Settings values.
     * @returns {{ok:boolean, message:string, error?:string, log:string[], stats:Object|null}}
     */
    function applyIndividualColors(targets, overrideOptions) {
        if (app.documents.length === 0) {
            return failResult("Please open a document first.");
        }

        var doc = app.activeDocument;
        var items = null;

        if (!targets) {
            items = doc.selection;
            if (!items || items.length === 0) {
                return failResult("Please select at least one graphic or text object.");
            }
        } else if (isSinglePageItem(targets)) {
            items = [targets];
        } else if (typeof targets.length === "number") {
            items = targets;
            if (items.length === 0) {
                return failResult("No target objects provided.");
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
                var rawWeight = cfg.strokeWeight;
                if (rawWeight === undefined || rawWeight === null || String(rawWeight).replace(/\s+/g, "") === "") {
                    throw new Error("Missing stroke weight in Settings tab.");
                }
                strokeWeightVal = parseFloat(String(rawWeight));
                if (isNaN(strokeWeightVal) || strokeWeightVal < 0) {
                    throw new Error("Invalid stroke weight in Settings tab: " + rawWeight);
                }
            }
        } catch (cfgErr) {
            return failResult(cfgErr.message);
        }

        var stats = { text: 0, fill: 0, line: 0, skipped: 0 };

        function applyFillOnlyToPath(pathItem) {
            pathItem.filled = true;
            pathItem.fillColor = fillColorPack.color;
            stats.fill++;
        }

        function applyLineOnlyToPath(pathItem) {
            pathItem.filled = false;
            pathItem.fillColor = noColor;
            pathItem.stroked = true;
            pathItem.strokeColor = lineColorPack.color;
            pathItem.strokeWidth = strokeWeightVal;
            if (useRoundCapJoin) {
                pathItem.strokeCap = StrokeCap.ROUNDENDCAP;
                pathItem.strokeJoin = StrokeJoin.ROUNDENDJOIN;
            }
            stats.line++;
        }

        function stylePathItem(item) {
            if (!item || item.locked || item.hidden) return;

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
                attrs.fillColor = textColorPack.color;
            }
            if (clearTextStroke) {
                attrs.strokeColor = noColor;
            }
        }

        function styleTextItem(textFrame) {
            var range = textFrame.textRange;
            if (!range) return;

            applyToCharacterAttributes(range.characterAttributes);

            if (range.characters && range.characters.length > 0) {
                for (var c = 0; c < range.characters.length; c++) {
                    applyToCharacterAttributes(range.characters[c].characterAttributes);
                }
            }
            stats.text++;
        }

        function processItem(item) {
            if (!item) return;
            if (item.locked || item.hidden) {
                stats.skipped++;
                return;
            }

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
            for (var i = 0; i < items.length; i++) {
                processItem(items[i]);
            }
            app.redraw();
        } catch (runErr) {
            return failResult("Failed to apply colors: " + runErr.message);
        }

        var summary =
            "Updated " + stats.text + " text, " +
            stats.fill + " closed shape(s), " +
            stats.line + " open path(s)" +
            (stats.skipped > 0 ? " (" + stats.skipped + " locked/hidden skipped)" : "") + ".";

        var log = [
            summary,
            "Source: " + settingsPack.source
        ];
        if (doText) log.push("Text fill: " + textColorPack.hex + (clearTextStroke ? " (no stroke)" : ""));
        else if (clearTextStroke) log.push("Text stroke cleared");
        if (doFill) log.push("Closed fill: " + fillColorPack.hex);
        if (doLine) log.push("Open line: " + lineColorPack.hex + ", " + strokeWeightVal + " pt" + (useRoundCapJoin ? ", round cap/join" : ""));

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
