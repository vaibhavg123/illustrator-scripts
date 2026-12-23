// js/custom_features.js
// Feature controller for custom JSX workflows. app.js stays the universal runner.
(function () {
    function safeLog(message, type) {
        if (window.VGTools && typeof window.VGTools.log === "function") {
            window.VGTools.log(message, type || "info");
        } else {
            console.log("[VGTools]", message);
        }
    }

    function safeRunScript(scriptPath, payload, done, label) {
        if (window.VGTools && typeof window.VGTools.runScript === "function") {
            window.VGTools.runScript(scriptPath, payload, done, label);
            return;
        }
        safeLog((label || scriptPath) + " -> VGTools runner not initialized yet.", "error");
        if (typeof done === "function") done(null);
    }

    function byId(id) {
        return document.getElementById(id);
    }

    function isChecked(id) {
        var el = byId(id);
        return !!(el && el.checked);
    }

    // Disables the buttons while a script runs; returns a function that restores them.
    function setBusy(buttons, active, busyLabel) {
        var list = buttons.filter(Boolean);
        var label = active.textContent;
        list.forEach(function (b) { b.disabled = true; });
        active.textContent = busyLabel;
        return function () {
            list.forEach(function (b) { b.disabled = false; });
            active.textContent = label;
        };
    }

    function bindAccordionPair(headerId, contentId) {
        var header = byId(headerId);
        var content = byId(contentId);
        if (!header || !content) return;

        // Once open, remove the height limit so new content is never clipped
        content.addEventListener("transitionend", function (e) {
            if (e.target === content && e.propertyName === "max-height" && header.classList.contains("active")) {
                content.style.maxHeight = "none";
            }
        });

        function toggle() {
            var open = !header.classList.contains("active");
            content.style.maxHeight = content.scrollHeight + 25 + "px";
            if (!open) {
                content.offsetHeight; // apply the pixel height before animating to 0
                content.style.maxHeight = "0px";
            }
            header.classList.toggle("active", open);
            header.setAttribute("aria-expanded", String(open));
        }

        header.tabIndex = 0;
        header.setAttribute("role", "button");
        header.setAttribute("aria-expanded", String(header.classList.contains("active")));
        header.onclick = toggle;
        header.onkeydown = function (e) {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggle();
            }
        };
    }

    function bindHideGraphicsFeature() {
        bindAccordionPair("hideGraphicsHeader", "hideGraphicsContent");

        var hideBtn = byId("btnRunHideGraphics");
        var unhideBtn = byId("btnUnhideAll");

        if (hideBtn) {
            hideBtn.onclick = function () {
                var payload = {
                    hideFill: isChecked("chkHideFill"),
                    hideText: isChecked("chkHideText"),
                    hideDashed: isChecked("chkHideDashed"),
                    hideOnlyLines: isChecked("chkHideOnlyLines")
                };

                if (!payload.hideFill && !payload.hideText && !payload.hideDashed && !payload.hideOnlyLines) {
                    safeLog("Hide Graphics -> Please check at least one option.", "warn");
                    return;
                }

                var restore = setBusy([hideBtn, unhideBtn], hideBtn, "Hiding...");
                safeRunScript("jsx/hide_graphics.jsx", payload, restore, "Hide Graphics");
            };
        }

        if (unhideBtn) {
            unhideBtn.onclick = function () {
                var restore = setBusy([hideBtn, unhideBtn], unhideBtn, "Restoring...");
                safeRunScript("jsx/unhide_graphics.jsx", {}, restore, "Unhide All");
            };
        }
    }

    // Template for future .jsx + HTML controls
    function bindTemplateFeature() {
        bindAccordionPair("templateToolHeader", "templateToolContent");

        var runBtn = byId("btnTemplateRun");
        if (!runBtn) return;

        runBtn.onclick = function () {
            var countInput = byId("templateCountInput");
            var modeSelect = byId("templateModeSelect");
            var count = countInput ? Number(countInput.value) : 1;

            if (!(count >= 1 && Math.floor(count) === count)) {
                safeLog("Template Tool -> Count must be a whole number, 1 or more.", "warn");
                return;
            }

            var payload = { count: count, mode: modeSelect ? modeSelect.value : "default" };
            var restore = setBusy([runBtn], runBtn, "Running...");
            safeRunScript("jsx/template_tool.jsx", payload, restore, "Template Tool");
        };
    }

    window.VGFeatureHandlers = {
        // Each binder skips controls that are not in the view, so any view id works
        initView: function () {
            bindHideGraphicsFeature();
            bindTemplateFeature();
        }
    };
})();

// Match the panel to Illustrator's interface colour, and follow theme changes
(function () {
    if (typeof window.CSInterface !== "function") return;
    var cs = new CSInterface();

    function applyTheme() {
        try {
            var c = cs.getHostEnvironment().appSkinInfo.panelBackgroundColor.color;
            var light = (c.red + c.green + c.blue) / 3 > 128;
            var shade = function (n) {
                return "rgb(" + [c.red, c.green, c.blue].map(function (v) {
                    return Math.max(0, Math.min(255, Math.round(v + n)));
                }).join(",") + ")";
            };
            var vars = {
                bg: shade(0),
                deep: shade(light ? 14 : -12),
                card: shade(light ? -12 : 14),
                line: shade(light ? -40 : 32),
                text: light ? "#1f1f1f" : "#f0f0f0",
                muted: light ? "#4a4a4a" : "#b4b4b4",
                focus: light ? "#005a9e" : "#7cc4fa"
            };
            Object.keys(vars).forEach(function (k) {
                document.documentElement.style.setProperty("--vg-" + k, vars[k]);
            });

            // The log stays dark on light themes so its message colours remain readable
            var style = document.getElementById("vg-theme-log");
            if (!style) {
                style = document.createElement("style");
                style.id = "vg-theme-log";
                document.head.appendChild(style);
            }
            style.textContent = light
                ? ".log-panel{--vg-deep:#1e1e1e;--vg-card:#333;--vg-line:#4a4a4a;--vg-text:#eee;--vg-muted:#aaa;color:#eee}"
                : "";
        } catch (e) {
            console.log("[VGTools] Theme sync failed", e);
        }
    }

    cs.addEventListener(CSInterface.THEME_COLOR_CHANGED_EVENT, applyTheme);
    applyTheme();
})();
