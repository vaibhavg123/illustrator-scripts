#target illustrator
  /*
  jsx/_panel_bridge.jsx
  Shared helpers for Layer Organizer scripts:
  - readPayload(): reads payload passed from HTML
  - progress(step, total, text): updates ScriptUI bar + optional host progress callback
  - respondSuccess(message, stats): returns JSON string (replaces alert())
  - respondError(error, stats): returns JSON error string
*/
var VGBridge = (function () {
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

    function readPayload() {
        try {
            if (typeof __VG_PAYLOAD__ !== "undefined" && __VG_PAYLOAD__) {
                return (typeof __VG_PAYLOAD__ === "string") ? eval("(" + __VG_PAYLOAD__ + ")") : __VG_PAYLOAD__;
            }
            if (typeof arguments !== "undefined" && arguments.length > 0 && arguments[0]) {
                return (typeof arguments[0] === "string") ? eval("(" + arguments[0] + ")") : arguments[0];
            }
        } catch (e) {}
        return {};
    }

    function createLoader(title, maxSteps) {
        var win = null, lbl = null, bar = null;
        try {
            win = new Window("palette", title || "Working...");
            win.orientation = "column";
            win.alignChildren = "fill";
            lbl = win.add("statictext", undefined, "Starting...");
            lbl.preferredSize = [360, 20];
            bar = win.add("progressbar", undefined, 0, Math.max(1, maxSteps || 100));
            bar.preferredSize = [360, 12];
            win.show();
            win.update();
        } catch (e) {
            win = null;
        }

        return {
            update: function (current, total, text) {
                if (win) {
                    try {
                        if (typeof total === "number" && total > 0) bar.maxvalue = total;
                        if (typeof current === "number") bar.value = current;
                        if (text) lbl.text = text;
                        win.update();
                    } catch (e) {}
                }
                // Optional hook if host exposes a live progress function in JSX globals
                try {
                    if (typeof window !== "undefined" && window.VGTools && typeof window.VGTools.progress === "function") {
                        window.VGTools.progress({ current: current, total: total, text: text || "" });
                    }
                } catch (e) {}
            },
            close: function () {
                if (win) {
                    try { win.close(); } catch (e) {}
                    win = null;
                }
            }
        };
    }

    return {
        toJson: toJson,
        readPayload: readPayload,
        createLoader: createLoader,
        respondSuccess: function (message, stats) {
            return toJson({ ok: true, message: message || "Completed.", stats: stats || {} });
        },
        respondError: function (error, stats) {
            return toJson({ ok: false, error: error || "Operation failed.", stats: stats || {} });
        }
    };
})();
