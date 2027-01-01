#target illustrator

(function () {
    function jsonStr(s) {
        return '"' + String(s)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r/g, "\\r")
            .replace(/\n/g, "\\n")
            .replace(/\t/g, "\\t") + '"';
    }

    function jsonResult(ok, message, logArr) {
        var items = [];
        if (logArr && logArr.length) {
            for (var i = 0; i < logArr.length; i++) {
                items.push(jsonStr(logArr[i]));
            }
        }
        var key = ok ? "message" : "error";
        return '{"ok":' + (ok ? "true" : "false") +
            ',"' + key + '":' + jsonStr(message) +
            ',"log":[' + items.join(",") + ']}';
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

    function readPayload() {
        var raw = $.global.VG_PAYLOAD ||
            $.global.panelPayload ||
            $.global.vgPayload ||
            $.global.scriptPayload;
        return parseJsonObject(raw) || {};
    }

    function normalizeHex(hex) {
        if (hex === undefined || hex === null) return null;
        var clean = String(hex).replace(/^\s+|\s+$/g, "").replace(/^#/, "");
        if (/^[0-9a-fA-F]{3}$/.test(clean)) {
            clean =
                clean.charAt(0) + clean.charAt(0) +
                clean.charAt(1) + clean.charAt(1) +
                clean.charAt(2) + clean.charAt(2);
        }
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
        return "#" + clean.toUpperCase();
    }

    function hexToRGBColor(hex) {
        var normalized = normalizeHex(hex);
        if (!normalized) return null;
        var clean = normalized.substring(1);
        var rgbColor = new RGBColor();
        rgbColor.red = parseInt(clean.substring(0, 2), 16);
        rgbColor.green = parseInt(clean.substring(2, 4), 16);
        rgbColor.blue = parseInt(clean.substring(4, 6), 16);
        return { color: rgbColor, hex: normalized };
    }

    function getSwatchByName(doc, name) {
        try {
            return doc.swatches.getByName(name);
        } catch (e) {
            return null;
        }
    }

    function getSpotByName(doc, name) {
        try {
            return doc.spots.getByName(name);
        } catch (e) {
            return null;
        }
    }

    function getOrCreateFillSwatch(doc, swatchName, rgbPack, updateExisting) {
        var sw = getSwatchByName(doc, swatchName);
        if (sw) {
            var swType = sw.color ? sw.color.typename : "";
            if (swType === "SpotColor") {
                if (updateExisting && sw.color.spot) {
                    sw.color.spot.color = rgbPack.color;
                }
                var scExisting = new SpotColor();
                scExisting.spot = sw.color.spot;
                scExisting.tint = 100;
                return { fillColor: scExisting, action: updateExisting ? "updated" : "reused" };
            }
            if (swType === "RGBColor" || swType === "CMYKColor" || swType === "GrayColor") {
                if (updateExisting) {
                    sw.color = rgbPack.color;
                }
                return { fillColor: sw.color, action: updateExisting ? "updated" : "reused" };
            }
            throw new Error('A non-solid swatch named "' + swatchName + '" already exists (' + swType + ").");
        }

        var existingSpot = getSpotByName(doc, swatchName);
        if (existingSpot) {
            if (updateExisting) {
                existingSpot.color = rgbPack.color;
            }
            var scFromSpot = new SpotColor();
            scFromSpot.spot = existingSpot;
            scFromSpot.tint = 100;
            return { fillColor: scFromSpot, action: updateExisting ? "updated" : "reused" };
        }

        try {
            // Global Process RGB Swatch (links Appearance Fill directly to Swatches)
            var spot = doc.spots.add();
            spot.name = swatchName;
            spot.colorType = ColorModel.PROCESS;
            spot.color = rgbPack.color;
            var scNew = new SpotColor();
            scNew.spot = spot;
            scNew.tint = 100;
            return { fillColor: scNew, action: "created" };
        } catch (spotErr) {
            var swNew = doc.swatches.add();
            swNew.name = swatchName;
            swNew.color = rgbPack.color;
            return { fillColor: swNew.color, action: "created" };
        }
    }

    function isSinglePageItem(obj) {
        return obj && (
            obj.typename === "GroupItem" ||
            obj.typename === "PathItem" ||
            obj.typename === "CompoundPathItem"
        );
    }

    function failResult(msg, logArr) {
        return { ok: false, error: msg, message: msg, log: logArr || [msg], stats: null };
    }

    /**
     * Universal function to create/reuse a linked Global Process RGB swatch
     * and apply it to Appearance > Fill of closed vector paths.
     *
     * @param {Array|PageItem|PageItems} [targets]         Defaults to doc.selection.
     * @param {Object}                   [overrideOptions] { hex, swatchName, updateExisting }
     */
    function applyRoomSwatch(targets, overrideOptions) {
        if (app.documents.length === 0) {
            return failResult("Please open a document first.");
        }

        var doc = app.activeDocument;
        var payload = readPayload();
        var opts = overrideOptions || {};

        var swatchName = String(
            opts.swatchName || payload.roomSwatchName || payload.roomColorName || "Room Color"
        ).replace(/^\s+|\s+$/g, "");
        var rawHex = (opts.hex !== undefined && opts.hex !== null)
            ? opts.hex
            : (payload.roomColorHex || payload.colorHex || "");
        var rgbPack = hexToRGBColor(rawHex);
        if (!rgbPack) {
            return failResult('Invalid hex color for ' + swatchName + ': "' + rawHex + '". Use a 3- or 6-digit hex code.');
        }

        var updateExisting = (typeof opts.updateExisting === "boolean")
            ? opts.updateExisting
            : (typeof payload.updateExistingSwatch === "boolean" ? payload.updateExistingSwatch : true);

        var items = null;
        if (!targets) {
            items = doc.selection;
            if (!items || items.length === 0) {
                return failResult("Select one or more closed graphics first, then click Apply for " + swatchName + ".");
            }
        } else if (isSinglePageItem(targets)) {
            items = [targets];
        } else if (typeof targets.length === "number" && targets.length > 0) {
            items = targets;
        } else {
            return failResult("No target objects provided.");
        }

        var swatchInfo;
        try {
            swatchInfo = getOrCreateFillSwatch(doc, swatchName, rgbPack, updateExisting);
        } catch (swErr) {
            return failResult("Swatch error for " + swatchName + ": " + swErr.message);
        }

        var stats = { applied: 0, skippedOpen: 0, skippedOther: 0 };

        function processItem(item) {
            if (!item) return;
            if (item.locked || item.hidden) {
                stats.skippedOther++;
                return;
            }
            if (item.typename === "PathItem") {
                if (item.guides || item.clipping) {
                    stats.skippedOther++;
                    return;
                }
                if (!item.closed) {
                    stats.skippedOpen++;
                    return;
                }
                item.filled = true;
                item.fillColor = swatchInfo.fillColor;
                stats.applied++;
            } else if (item.typename === "CompoundPathItem") {
                for (var i = 0; i < item.pathItems.length; i++) {
                    processItem(item.pathItems[i]);
                }
            } else if (item.typename === "GroupItem") {
                for (var j = 0; j < item.pageItems.length; j++) {
                    processItem(item.pageItems[j]);
                }
            } else {
                stats.skippedOther++;
            }
        }

        try {
            for (var i = 0; i < items.length; i++) {
                processItem(items[i]);
            }
            app.redraw();
        } catch (err) {
            return failResult("Error applying " + swatchName + ": " + err.message);
        }

        if (stats.applied === 0) {
            return failResult(
                "No editable closed vector paths found in selection.",
                [
                    "Selected items: " + items.length,
                    "Skipped open paths: " + stats.skippedOpen,
                    "Skipped (locked/hidden/guides/clipping/non-path): " + stats.skippedOther
                ]
            );
        }

        var msg = "Applied swatch '" + swatchName + "' (" + rgbPack.hex + ") to " + stats.applied + " shape(s) (Appearance Fill).";
        var log = [
            "Swatch " + swatchInfo.action + ": " + swatchName,
            "Hex: " + rgbPack.hex + " (RGB " + rgbPack.color.red + ", " + rgbPack.color.green + ", " + rgbPack.color.blue + ")",
            "Closed shapes filled: " + stats.applied
        ];
        if (stats.skippedOpen > 0) log.push("Open paths skipped: " + stats.skippedOpen);
        if (stats.skippedOther > 0) log.push("Skipped (locked/hidden/guides/clipping/non-path): " + stats.skippedOther);

        return { ok: true, message: msg, log: log, stats: stats };
    }

    $.global.VG_applyRoomSwatch = applyRoomSwatch;

    if ($.global.VG_LOAD_ONLY) {
        $.global.VG_LOAD_ONLY = false;
        return jsonResult(true, "VG_applyRoomSwatch loaded.", []);
    }

    var payload = readPayload();
    var fromUi = !!(payload && payload._fromHtmlUi);
    var res = applyRoomSwatch();

    if (!res.ok && !fromUi) {
        alert(res.error);
    }

    return jsonResult(res.ok, res.ok ? res.message : res.error, res.log);
})();
