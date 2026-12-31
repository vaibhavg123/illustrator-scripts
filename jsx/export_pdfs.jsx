#target illustrator

(function () {
    if (app.documents.length === 0) {
        alert("Please open a saved .ai document first.");
        return;
    }

    var doc = app.activeDocument;

    // Decode URI-encoded filenames without throwing on literal '%' characters
    function safeDecode(str) {
        try {
            return decodeURI(String(str || ""));
        } catch (e) {
            return String(str || "");
        }
    }

    // Cross-platform path comparison (case-insensitive on Windows)
    function samePath(a, b) {
        if (!a || !b) return false;
        var p1 = String(a.fsName ? a.fsName : a).replace(/\\/g, "/");
        var p2 = String(b.fsName ? b.fsName : b).replace(/\\/g, "/");
        var isWin = ($.os.toLowerCase().indexOf("windows") !== -1);
        return isWin ? (p1.toLowerCase() === p2.toLowerCase()) : (p1 === p2);
    }

    // Verify the document is saved (doc.path / doc.fullName throw on unsaved docs)
    var aiFile;
    var folder;
    try {
        aiFile = new File(doc.fullName);
        folder = doc.path;
    } catch (e) {
        alert("Please save your .ai file first before running this script.");
        return;
    }

    if (!folder || !folder.exists || !aiFile.exists) {
        alert("The saved .ai file could not be found on disk.\nPlease save your .ai file first and try again.");
        return;
    }

    // Require an .ai file so a source .pdf/.eps/.svg is never overwritten
    var encodedName = String(aiFile.name || doc.name);
    var aiFileName = safeDecode(encodedName);
    if (!/\.ai$/i.test(encodedName)) {
        alert(
            "The active document is not an .ai file:\n" + aiFileName +
            "\n\nPlease open the original .ai file and try again."
        );
        return;
    }

    // Guard against mismatched PDFs and lost edits when there are unsaved changes
    var didSaveOriginal = false;
    if (!doc.saved) {
        var saveFirst = confirm(
            "This .ai file has unsaved changes.\n\n" +
            "Click OK to save your .ai file first so all PDFs match and no edits are lost.\n" +
            "Click Cancel to abort without exporting."
        );
        if (!saveFirst) {
            return;
        }
        try {
            doc.save();
            didSaveOriginal = true;
        } catch (saveErr) {
            alert("Could not save the .ai file:\n" + saveErr.message + "\n\nExport cancelled.");
            return;
        }
    }

    // Build output paths using URI-safe segments (handles spaces, %, #, Unicode, and root folders)
    var folderUri = String(folder.absoluteURI).replace(/\/+$/, "");
    var encodedBaseName = encodedName.replace(/\.ai$/i, "");
    var pdfBaseFile = new File(folderUri + "/" + encodedBaseName + ".pdf");
    var pdfFurnishedFile = new File(folderUri + "/" + encodedBaseName + "-Furnished.pdf");
    var pdfUnfurnishedFile = new File(folderUri + "/" + encodedBaseName + "-Unfurnished.pdf");

    function getPdfOptions() {
        var opts = new PDFSaveOptions();
        opts.preserveEditability = true;    // Set false for smaller non-Illustrator PDFs
        opts.viewAfterSaving = false;       // Stop PDF viewer from interrupting the script
        opts.saveMultipleArtboards = false; // Keep exact base / -Furnished / -Unfurnished filenames
        return opts;
    }

    // Matches FURN, Furn1, A-FURN, FURN_1, Furniture, Furnishings, Furnished
    // Avoids false matches on Furnace or Unfurnished
    function isFurnitureLayer(layerName) {
        var n = String(layerName || "").toLowerCase();
        if (!n) return false;
        if (n.indexOf("unfurn") !== -1) return false;
        return (
            n.indexOf("furniture") !== -1 ||
            /(^|[^a-z])furn(ish(ed|ings?)?)?(?![a-z])/.test(n)
        );
    }

    // Recursively check if any layer or sublayer matches furniture/furn
    function hasFurnitureLayer(layersCollection) {
        for (var i = 0; i < layersCollection.length; i++) {
            var lyr = layersCollection[i];
            if (isFurnitureLayer(lyr.name)) {
                return true;
            }
            if (lyr.layers && lyr.layers.length > 0 && hasFurnitureLayer(lyr.layers)) {
                return true;
            }
        }
        return false;
    }

    // Recursively set visibility on layers and sublayers
    function setLayersVisibility(layersCollection, hideFurniture, layerErrors) {
        for (var i = 0; i < layersCollection.length; i++) {
            var lyr = layersCollection[i];
            var wasLocked = false;
            var unlocked = false;

            try {
                wasLocked = lyr.locked;
                if (wasLocked) {
                    lyr.locked = false;
                }
                unlocked = true;
            } catch (lockErr) {
                layerErrors.push("Could not unlock \"" + lyr.name + "\": " + lockErr.message);
            }

            var hideThis = hideFurniture && isFurnitureLayer(lyr.name);

            try {
                lyr.visible = !hideThis;
            } catch (visErr) {
                layerErrors.push("Could not update visibility of \"" + lyr.name + "\": " + visErr.message);
            }

            // Do not force sublayers visible inside a hidden furniture parent layer
            if (!hideThis && lyr.layers && lyr.layers.length > 0) {
                setLayersVisibility(lyr.layers, hideFurniture, layerErrors);
            }

            if (wasLocked && unlocked) {
                try {
                    lyr.locked = true;
                } catch (relockErr) {
                    layerErrors.push("Could not re-lock \"" + lyr.name + "\": " + relockErr.message);
                }
            }
        }
    }

    // Close only the target PDF or working .ai tab (never another open document)
    function closeTargetDoc(targetA, targetB) {
        if (app.documents.length === 0) return false;
        var cur = app.activeDocument;
        var curFile;
        try {
            curFile = new File(cur.fullName);
        } catch (e) {
            return false;
        }
        if (samePath(curFile, targetA) || (targetB && samePath(curFile, targetB))) {
            cur.close(SaveOptions.DONOTSAVECHANGES);
            return true;
        }
        return false;
    }

    // Reopen the original .ai (or focus it if already open)
    function ensureOriginalOpen() {
        for (var i = 0; i < app.documents.length; i++) {
            try {
                if (samePath(new File(app.documents[i].fullName), aiFile)) {
                    app.activeDocument = app.documents[i];
                    return app.documents[i];
                }
            } catch (e) {
                // Skip unsaved documents
            }
        }
        if (aiFile.exists) {
            return app.open(aiFile);
        }
        return null;
    }

    var origInteraction = app.userInteractionLevel;
    var savedFiles = [];
    var layerErrors = [];
    var currentStep = "preparing export";
    var currentPdfFile = pdfBaseFile;
    var exportError = null;
    var furnitureExists = false;
    var needReopen = false;

    try {
        app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;

        furnitureExists = hasFurnitureLayer(doc.layers);

        // 1. Export <Name>.pdf with furniture visible (all layers ON)
        currentPdfFile = pdfBaseFile;
        currentStep = "saving " + safeDecode(pdfBaseFile.name);
        needReopen = true;
        setLayersVisibility(doc.layers, false, layerErrors);
        doc.saveAs(pdfBaseFile, getPdfOptions());
        savedFiles.push(safeDecode(pdfBaseFile.name));

        // Close exported PDF without saving, then reopen untouched original .ai
        currentStep = "reopening " + aiFileName;
        closeTargetDoc(pdfBaseFile, aiFile);
        doc = app.open(aiFile);
        needReopen = false;

        // 2. Export <Name>-Furnished.pdf with furniture visible (all layers ON)
        currentPdfFile = pdfFurnishedFile;
        currentStep = "saving " + safeDecode(pdfFurnishedFile.name);
        needReopen = true;
        setLayersVisibility(doc.layers, false, layerErrors);
        doc.saveAs(pdfFurnishedFile, getPdfOptions());
        savedFiles.push(safeDecode(pdfFurnishedFile.name));

        // Close exported PDF without saving, then reopen untouched original .ai
        currentStep = "reopening " + aiFileName;
        closeTargetDoc(pdfFurnishedFile, aiFile);
        doc = app.open(aiFile);
        needReopen = false;

        // 3. Export <Name>-Unfurnished.pdf without furniture when a furniture/furn layer exists
        if (furnitureExists) {
            currentPdfFile = pdfUnfurnishedFile;
            currentStep = "saving " + safeDecode(pdfUnfurnishedFile.name);
            needReopen = true;
            setLayersVisibility(doc.layers, true, layerErrors);
            doc.saveAs(pdfUnfurnishedFile, getPdfOptions());
            savedFiles.push(safeDecode(pdfUnfurnishedFile.name));

            // Close exported PDF without saving, then reopen untouched original .ai
            currentStep = "reopening " + aiFileName;
            closeTargetDoc(pdfUnfurnishedFile, aiFile);
            doc = app.open(aiFile);
            needReopen = false;
        }
    } catch (err) {
        exportError = err;
        // Restore the clean original .ai if anything failed mid-export
        if (needReopen) {
            try {
                closeTargetDoc(currentPdfFile, aiFile);
                ensureOriginalOpen();
            } catch (recoverErr) {
                // Keep original exportError as the primary message
            }
        }
    } finally {
        app.userInteractionLevel = origInteraction;
    }

    if (exportError) {
        var errMsg = "Error while " + currentStep + ":\n" + exportError.message;
        if (savedFiles.length > 0) {
            errMsg += "\n\nAlready saved:\n\u2022 " + savedFiles.join("\n\u2022 ");
        }
        if (currentStep.indexOf("saving ") === 0) {
            errMsg += "\n\nTip: If that PDF is open in Acrobat or another viewer, close it and try again.";
        }
        alert(errMsg);
        return;
    }

    var message = "Export complete!\n\nSaved:\n\u2022 " + savedFiles.join("\n\u2022 ");
    if (!furnitureExists) {
        message += "\n\nNo 'FURN' or 'Furniture' layer found; skipped " + safeDecode(pdfUnfurnishedFile.name) + ".";
    }
    if (layerErrors.length > 0) {
        message += "\n\nWarnings:\n\u2022 " + layerErrors.join("\n\u2022 ");
    }
    message += didSaveOriginal
        ? "\n\nOriginal .ai file was saved first and reopened (" + aiFileName + ")."
        : "\n\nOriginal .ai file was not overwritten and has been reopened (" + aiFileName + ").";

    alert(message);
})();
