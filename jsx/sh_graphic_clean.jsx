(function () {
var fromHtmlUi = (typeof $.global.VG_PAYLOAD === "string" && $.global.VG_PAYLOAD.indexOf("_fromHtmlUi") !== -1);

function jsonStr(s) {
    return '"' + String(s || "")
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n") + '"';
}
function makeResult(ok, message, logArr) {
    var parts = [];
    if (logArr && logArr.length) {
        for (var i = 0; i < logArr.length; i++) parts.push(jsonStr(logArr[i]));
    }
    return '{"ok":' + (ok ? 'true' : 'false') +
        ',"message":' + jsonStr(message) +
        ',"error":' + (ok ? '""' : jsonStr(message)) +
        ',"log":[' + parts.join(",") + ']}';
}

if (app.documents.length === 0) {
    if (!fromHtmlUi) alert("Open a document first.");
    return makeResult(false, "Open a document first.", ["No active document found."]);
}
