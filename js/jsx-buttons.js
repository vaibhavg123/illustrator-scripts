(function () {
    if (window.__jsxButtonsBound) return;
    window.__jsxButtonsBound = true;

    document.addEventListener("click", function (e) {
        var btn = e.target.closest("button[data-run-jsx]");
        if (!btn) return;

        var path = btn.getAttribute("data-run-jsx");
        var label = btn.textContent.trim();
        var status = btn.nextElementSibling;
        if (!status || !status.classList.contains("jsx-status")) {
            status = document.createElement("p");
            status.className = "jsx-status";
            status.style.cssText = "margin:0; font-size:11px; color:#9fb0c3;";
            btn.parentNode.insertBefore(status, btn.nextSibling);
        }

        function finish(result) {
            btn.disabled = false;
            var failed = /EvalScript error/i.test(String(result));
            status.textContent = failed ? label + " failed. Check the script path." : label + " finished.";
        }

        if (!window.VGTools || typeof window.VGTools.runScript !== "function") {
            status.textContent = "Script runner is not available.";
            return;
        }
        btn.disabled = true;
        status.textContent = "Running " + label + "...";
        try {
            var ret = window.VGTools.runScript(path, {}, finish, label);
            if (ret && ret.then) ret.then(finish, function () { finish("EvalScript error"); });
        } catch (err) {
            btn.disabled = false;
            status.textContent = "Error: " + err.message;
        }
    });
})();
