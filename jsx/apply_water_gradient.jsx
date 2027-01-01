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

    function parseJsonAny(raw) {
        if (!raw) return null;
        if (typeof raw === "object") return raw;
        if (typeof raw !== "string") return null;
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
        return null;
    }

    function readPanelPayload() {
        var raw = $.global.VG_PAYLOAD ||
            $.global.panelPayload ||
            $.global.vgPayload ||
            $.global.scriptPayload;
        var obj = parseJsonAny(raw);
        return (obj && typeof obj === "object" && !(obj instanceof Array)) ? obj : {};
    }

    function readGradientListFromPanel() {
        var liveList = parseJsonAny($.global.VG_GRADIENT_SWATCHES);
        if (liveList instanceof Array) return liveList;

        var payload = readPanelPayload();
        if (payload.gradientSwatches) {
            var fromPayload = parseJsonAny(payload.gradientSwatches);
            if (fromPayload instanceof Array) return fromPayload;
        }

        // Backward compatibility for single-swatch payload
        var single = parseJsonAny($.global.VG_WATER_GRADIENT) || parseJsonAny(payload.waterGradient);
        if (single && typeof single === "object") {
            return [single];
        }
        return null;
    }

    function readDefaultUpdateExisting() {
        if (typeof $.global.VG_GRADIENT_UPDATE_EXISTING === "boolean") {
            return $.global.VG_GRADIENT_UPDATE_EXISTING;
        }
        var payload = readPanelPayload();
        if (typeof payload.gradientUpdateExisting === "boolean") {
            return payload.gradientUpdateExisting;
        }
        return false;
    }

    function mergeObjects(base, overrides) {
        var out = {};
        var k;
        if (base && typeof base === "object") {
            for (k in base) {
                if (base.hasOwnProperty(k)) out[k] = base[k];
            }
        }
        if (overrides && typeof overrides === "object") {
            for (k in overrides) {
                if (overrides.hasOwnProperty(k) && overrides[k] !== undefined) out[k] = overrides[k];
            }
        }
        return out;
    }

    function trimStr(val) {
        return String(val === undefined || val === null ? "" : val).replace(/^\s+|\s+$/g, "");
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
            throw new Error("Invalid gradient hex color in Settings: " + hex);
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

    function getGradientByName(doc, name) {
        try {
            return doc.gradients.getByName(name);
        } catch (e) {
            return null;
        }
    }

    function getSwatchByName(doc, name) {
        try {
            return doc.swatches.getByName(name);
        } catch (e) {
            return null;
        }
    }

    function setThreeGradientStops(grad, rgbPacks) {
        while (grad.gradientStops.length < 3) {
            grad.gradientStops.add();
        }
        while (grad.gradientStops.length > 3) {
            grad.gradientStops[grad.gradientStops.length - 1].remove();
        }

        // Set outer stops before midpoint to avoid clamping conflicts
        grad.gradientStops[0].rampPoint = 0;
        grad.gradientStops[2].rampPoint = 100;
        grad.gradientStops[1].rampPoint = 50;

        for (var i = 0; i < 3; i++) {
            var st = grad.gradientStops[i];
            st.midPoint = 50;
            st.opacity = 100;
            st.color = rgbPacks[i].color;
        }
    }

    function resolveGradientConfig(list, targetId, targetName) {
        if (!list || list.length === 0) return null;

        var idNeedle = trimStr(targetId);
        var nameNeedle = trimStr(targetName).toLowerCase();
        var i;

        if (idNeedle) {
            for (i = 0; i < list.length; i++) {
                if (list[i] && trimStr(list[i].id) === idNeedle) return list[i];
            }
        }
        if (nameNeedle) {
            for (i = 0; i < list.length; i++) {
                if (list[i] && trimStr(list[i].swatchName).toLowerCase() === nameNeedle) return list[i];
            }
        }
        return list[0];
    }

    function validateGradientConfig(cfg, fallbackUpdateExisting) {
        var gradName = trimStr(cfg.swatchName);
        if (!gradName) {
            throw new Error("Gradient swatch name cannot be empty in Settings.");
        }

        var gradType = (trimStr(cfg.type || "linear").toLowerCase() === "radial") ? "radial" : "linear";
        var angleVal = 0;
        if (gradType === "linear") {
            angleVal = parseFloat(String(cfg.angle));
            if (isNaN(angleVal) || !isFinite(angleVal)) {
                throw new Error('Invalid angle for "' + gradName + '" in Settings: ' + cfg.angle);
            }
        } else {
            var parsedAng = parseFloat(String(cfg.angle));
            angleVal = (isNaN(parsedAng) || !isFinite(parsedAng)) ? 0 : parsedAng;
        }

        var updateExisting = (typeof cfg.updateExisting === "boolean")
            ? cfg.updateExisting
            : !!fallbackUpdateExisting;

        var rgbPacks = [
            makeRGBColor(cfg.startHex),
            makeRGBColor(cfg.midHex),
            makeRGBColor(cfg.endHex)
        ];

        return {
            swatchName: gradName,
            type: gradType,
            angle: angleVal,
            updateExisting: updateExisting,
            rgbPacks: rgbPacks
        };
    }

    /**
     * Universal helper: creates or updates one gradient swatch in doc.gradients
     * (automatically appears in Illustrator's Swatches panel).
     */
    function addOrUpdateGradientSwatch(doc, swatchCfg, fallbackUpdateExisting) {
        var v = validateGradientConfig(swatchCfg, fallbackUpdateExisting);
        var targetType = (v.type === "radial") ? GradientType.RADIAL : GradientType.LINEAR;
        var grad = getGradientByName(doc, v.swatchName);

        if (!grad) {
            var sw = getSwatchByName(doc, v.swatchName);
            if (sw) {
                if (sw.color && sw.color.typename === "GradientColor") {
                    grad = sw.color.gradient;
                } else {
                    throw new Error('A non-gradient swatch named "' + v.swatchName + '" already exists.');
                }
            }
        }

        var action;
        if (grad) {
            if (v.updateExisting) {
                grad.type = targetType;
                setThreeGradientStops(grad, v.rgbPacks);
                action = "updated";
            } else {
                action = "reused";
            }
        } else {
            grad = doc.gradients.add();
            grad.name = v.swatchName;
            grad.type = targetType;
            setThreeGradientStops(grad, v.rgbPacks);
            action = "created";
        }

        var typeLabel = (grad.type === GradientType.RADIAL) ? "Radial" : ("Linear " + v.angle + "°");
        return {
            ok: true,
            action: action,
            name: v.swatchName,
            gradient: grad,
            type: v.type,
            angle: v.angle,
            typeLabel: typeLabel,
            stops: [v.rgbPacks[0].hex, v.rgbPacks[1].hex, v.rgbPacks[2].hex]
        };
    }

    function failResult(msg, logArr) {
        return { ok: false, error: msg, message: msg, log: logArr || [msg], stats: null };
    }

    /**
     * Universal function: adds/updates multiple gradient swatches from the Settings
     * panel input boxes (or an optional custom array) into the active document's Swatches.
     * No selection is required.
     *
     * @param {Array}  [customList]      Optional array of gradient config objects.
     * @param {Object} [overrideOptions] { updateExisting?: boolean }
     */
    function addAllGradientSwatches(customList, overrideOptions) {
        if (app.documents.length === 0) {
            return failResult("Please open a document first.");
        }

        var doc = app.activeDocument;
        var list = (customList instanceof Array) ? customList : readGradientListFromPanel();
        if (!list || list.length === 0) {
            return failResult("No gradient swatches found in Settings. Add at least one gradient in the Settings tab.");
        }

        var opts = overrideOptions || {};
        var fallbackUpdate = (typeof opts.updateExisting === "boolean")
            ? opts.updateExisting
            : readDefaultUpdateExisting();

        var stats = { created: 0, updated: 0, reused: 0, failed: 0, duplicateSkipped: 0 };
        var seenNames = {};
        var log = [];
        var gradients = [];

        for (var i = 0; i < list.length; i++) {
            var itemCfg = list[i];
            if (!itemCfg || typeof itemCfg !== "object") continue;

            var nameKey = trimStr(itemCfg.swatchName).toLowerCase();
            if (nameKey && seenNames[nameKey]) {
                stats.duplicateSkipped++;
                log.push('Skipped duplicate swatch name: "' + trimStr(itemCfg.swatchName) + '"');
                continue;
            }
            if (nameKey) seenNames[nameKey] = true;

            try {
                var merged = (typeof opts.updateExisting === "boolean")
                    ? mergeObjects(itemCfg, { updateExisting: opts.updateExisting })
                    : itemCfg;
                var info = addOrUpdateGradientSwatch(doc, merged, fallbackUpdate);
                stats[info.action]++;
                gradients.push(info.gradient);
                log.push(
                    info.action.charAt(0).toUpperCase() + info.action.slice(1) + ": " +
                    info.name + " (" + info.typeLabel + ", " + info.stops.join(" -> ") + ")"
                );
            } catch (err) {
                stats.failed++;
                log.push("Error (" + (trimStr(itemCfg.swatchName) || ("#" + (i + 1))) + "): " + err.message);
            }
        }

        try {
            app.redraw();
        } catch (rErr) {}

        var totalOk = stats.created + stats.updated + stats.reused;
        if (totalOk === 0) {
            return failResult("Failed to add gradient swatches.", log);
        }

        var summary =
            "Synced " + totalOk + " gradient swatch(es) (" +
            stats.created + " created, " + stats.updated + " updated, " + stats.reused + " reused" +
            (stats.failed > 0 ? ", " + stats.failed + " failed" : "") + ").";

        return {
            ok: true,
            message: summary,
            log: [summary].concat(log),
            stats: stats,
            gradients: gradients
        };
    }

    function isSinglePageItem(obj) {
        return obj && (
            obj.typename === "GroupItem" ||
            obj.typename === "PathItem" ||
            obj.typename === "CompoundPathItem"
        );
    }

    /**
     * Universal function: applies one gradient swatch from Settings panel input boxes
     * to Appearance > Fill of closed vector paths (or syncs all swatches when action === "syncAll").
     *
     * @param {Array|PageItem|PageItems} [targets]         Defaults to doc.selection.
     * @param {Object}                   [overrideOptions] { id, swatchName, type, angle, startHex, midHex, endHex, updateExisting, action }
     */
    function applyWaterGradient(targets, overrideOptions) {
        var payload = readPanelPayload();
        var opts = overrideOptions || {};
        var action = trimStr(opts.action || payload.gradientAction || "apply");

        if (action === "syncAll") {
            return addAllGradientSwatches(opts.swatches || null, opts);
        }

        if (app.documents.length === 0) {
            return failResult("Please open a document first.");
        }

        var doc = app.activeDocument;
        var items = null;

        if (!targets) {
            items = doc.selection;
            if (!items || items.length === 0) {
                return failResult("Please select at least one closed graphic shape.");
            }
        } else if (isSinglePageItem(targets)) {
            items = [targets];
        } else if (typeof targets.length === "number" && targets.length > 0) {
            items = targets;
        } else {
            return failResult("No target objects provided.");
        }

        var list = readGradientListFromPanel();
        var targetId = opts.id !== undefined ? opts.id : payload.gradientId;
        var targetName = opts.swatchName !== undefined ? opts.swatchName : payload.gradientName;

        var baseCfg = resolveGradientConfig(list, targetId, targetName);
        if (!baseCfg && !(opts.swatchName && opts.startHex && opts.midHex && opts.endHex)) {
            return failResult("No gradient swatch settings found. Open the panel Settings tab first.");
        }

        var cfg = mergeObjects(baseCfg || {}, opts);
        var defaultUpdate = readDefaultUpdateExisting();

        var gradInfo;
        try {
            gradInfo = addOrUpdateGradientSwatch(doc, cfg, defaultUpdate);
        } catch (err) {
            return failResult(err.message);
        }

        var gc = new GradientColor();
        gc.gradient = gradInfo.gradient;
        if (gradInfo.gradient.type === GradientType.LINEAR) {
            gc.angle = gradInfo.angle;
        }

        var stats = { filled: 0, skippedOpen: 0, skippedOther: 0 };

        function processItem(item) {
            if (!item || item.locked || item.hidden) {
                stats.skippedOther++;
                return;
            }
            if (item.typename === "GroupItem") {
                for (var i = 0; i < item.pageItems.length; i++) {
                    processItem(item.pageItems[i]);
                }
            } else if (item.typename === "CompoundPathItem") {
                for (var j = 0; j < item.pathItems.length; j++) {
                    processItem(item.pathItems[j]);
                }
            } else if (item.typename === "PathItem") {
                if (item.guides || item.clipping) {
                    stats.skippedOther++;
                    return;
                }
                if (!item.closed) {
                    stats.skippedOpen++;
                    return;
                }
                item.filled = true;
                item.fillColor = gc;
                stats.filled++;
            } else {
                stats.skippedOther++;
            }
        }

        try {
            for (var k = 0; k < items.length; k++) {
                processItem(items[k]);
            }
            app.redraw();
        } catch (runErr) {
            return failResult("Failed to apply gradient: " + runErr.message);
        }

        if (stats.filled === 0) {
            return failResult("No closed shapes filled (" + stats.skippedOpen + " open path(s) skipped).");
        }

        var summary = "Applied gradient '" + gradInfo.name + "' to " + stats.filled + " shape(s) (Appearance Fill).";
        var log = [
            summary,
            "Gradient " + gradInfo.action + ": " + gradInfo.name + " (" + gradInfo.typeLabel + ")",
            "Stops: " + gradInfo.stops.join(" -> ")
        ];
        if (stats.skippedOpen > 0) log.push("Open paths skipped: " + stats.skippedOpen);
        if (stats.skippedOther > 0) log.push("Locked/hidden/guides/text skipped: " + stats.skippedOther);

        return { ok: true, message: summary, log: log, stats: stats };
    }

    $.global.VG_addOrUpdateGradientSwatch = addOrUpdateGradientSwatch;
    $.global.VG_addAllGradientSwatches = addAllGradientSwatches;
    $.global.VG_applyWaterGradient = applyWaterGradient;
    $.global.VG_applyGradientSwatch = applyWaterGradient;

    if ($.global.VG_LOAD_ONLY) {
        $.global.VG_LOAD_ONLY = false;
        return buildJsonResult(true, "VG gradient swatch functions loaded.", []);
    }

    var payload = readPanelPayload();
    var fromUi = !!(payload && payload._fromHtmlUi);
    var res = applyWaterGradient();

    if (!res.ok && !fromUi) {
        alert(res.error);
    }
    return buildJsonResult(res.ok, res.ok ? res.message : res.error, res.log);
})();
