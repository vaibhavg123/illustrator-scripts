//@target illustrator
app.preferences.setBooleanPreference('ShowExternalJSXWarning', false);

(function () {
  var SCRIPT = {
    name: 'Rename Items',
    version: 'v.1.6.3'
  };

  var CFG = {
    aiVers: parseFloat(app.version),
    isMac: /mac/i.test($.os),
    isTabRemap: false
  };

  var PH = {
    name: '{n}',
    numUp: '{nu}',
    numDown: '{nd}'
  };

  var SETTINGS = {
    name: SCRIPT.name.replace(/\s+/g, '_') + '_data.json',
    folder: Folder.myDocuments + '/Adobe Scripts/'
  };

  function main() {
    if (!documents.length) {
      alert('Error\nOpen a document and try again.');
      return;
    }

    var doc = activeDocument;
    var actLayer = doc.activeLayer;
    var actAb = doc.artboards[doc.artboards.getActiveArtboardIndex()];
    var selItems = getSelectedPageItems();
    var uniqLayers = getUniqueLayers(selItems);
    var isMultiSel = selItems.length > 1;

    var winFlickerFix = !CFG.isMac && CFG.aiVers < 26.4;

    var win = new Window('dialog', SCRIPT.name + ' ' + SCRIPT.version);
    win.orientation = 'column';
    win.alignChildren = ['fill', 'center'];

    var grpTarget = win.add('group');
    var selRb, layerRb, abRb;

    if (selItems.length > 0) {
      selRb = grpTarget.add('radiobutton', undefined, 'Selection');
      selRb.value = true;
      layerRb = grpTarget.add('radiobutton', undefined, 'Parent layer(s)');
    } else {
      layerRb = grpTarget.add('radiobutton', undefined, 'Layer');
      layerRb.value = true;
      abRb = grpTarget.add('radiobutton', undefined, 'Active artboard');
    }

    var grpName = win.add('group');
    grpName.alignChildren = 'fill';
    grpName.orientation = 'column';

    var nameTitle = grpName.add('statictext', undefined, 'Rename ');
    nameTitle.text += isMultiSel ? selItems.length + ' items to' : 'to';

    var nameInp = grpName.add('edittext', undefined, '');
    if (!winFlickerFix || CFG.isTabRemap) {
      nameInp.active = true;
    }

    var isReplcSym;
    if (selItems.length === 1 && isSymbol(selItems[0])) {
      isReplcSym = win.add('checkbox', undefined, 'Rename parent symbol');
    }

    var replcInp;
    if (isMultiSel || selItems.length === 0) {
      var grpReplc = win.add('group');
      grpReplc.alignChildren = 'fill';
      grpReplc.orientation = 'column';

      grpReplc.add('statictext', undefined, 'Search for (optional)');
      replcInp = grpReplc.add('edittext', undefined, '');
      replcInp.helpTip = 'Enter the part of the name\nyou want to replace';
    }

    var isAll;
    if (selItems.length === 0) {
      isAll = win.add('checkbox', undefined, 'Replace in all ');
      isAll.text += (abRb && abRb.value) ? 'artboards' : 'doc layers';
    }

    var countInp;
    if (isMultiSel) {
      win.add('statictext', undefined, 'Click to add placeholder');

      var grpPH = win.add('group');
      grpPH.alignChildren = ['fill', 'fill'];

      putPlaceholder('Name', [0, 0, 50, 20], grpPH, PH.name);
      putPlaceholder('Num \u2191', [0, 0, 50, 20], grpPH, PH.numUp);
      putPlaceholder('Num \u2193', [0, 0, 50, 20], grpPH, PH.numDown);

      var grpNum = win.add('group');
      grpNum.add('statictext', undefined, 'Start number at');
      countInp = grpNum.add('edittext', undefined, '1');
      countInp.preferredSize.width = 40;

      countInp.onChange = function () {
        this.text = String(convertToInt(this.text, 1));
      };

      shiftInputNumValue(countInp);
    }

    var btns = win.add('group');
    btns.alignChildren = ['fill', 'center'];

    var cancel = btns.add('button', undefined, 'Cancel', { name: 'cancel' });
    cancel.helpTip = 'Press Esc to Close';

    var ok = btns.add('button', undefined, 'OK', { name: 'ok' });
    ok.helpTip = 'Press Enter to Run';

    var copyright = win.add('statictext', undefined, '\u00A9 Sergey Osokin. Visit Github');
    copyright.justify = 'center';

    loadSettings();
    nameInp.text = getPlaceholder() || 'Text_1';
    if (!isUndefined(layerRb) && layerRb.value) {
      nameTitle.text = nameTitle.text.replace('items', 'layers');
    }

    if (!isUndefined(selRb)) {
      var layerTmpInp = '';
      var selTmpInp = '';
      var isEditSel = selRb.value;

      if (layerRb.value) {
        nameTitle.text = nameTitle.text.replace(/\d+/g, uniqLayers.length);
      }

      selRb.onClick = function () {
        if (!isEditSel) layerTmpInp = nameInp.text;
        nameTitle.text = nameTitle.text.replace(/\d+/g, selItems.length);
        nameTitle.text = nameTitle.text.replace('layers', 'items');
        nameInp.text = !isEmpty(selTmpInp) ? selTmpInp : getPlaceholder();
        isEditSel = true;
      };

      layerRb.onClick = function () {
        if (isEditSel) selTmpInp = nameInp.text;
        nameTitle.text = nameTitle.text.replace(/\d+/g, uniqLayers.length);
        nameTitle.text = nameTitle.text.replace('items', 'layers');
        if (!isUndefined(isReplcSym)) isReplcSym.value = false;
        nameInp.text = !isEmpty(layerTmpInp) ? layerTmpInp : getPlaceholder();
        isEditSel = false;
      };
    } else if (!isUndefined(abRb)) {
      var abTmpInp = '';
      var abLayerTmpInp = '';
      var isEditAb = abRb.value;

      layerRb.onClick = function () {
        if (isEditAb) abTmpInp = nameInp.text;
        if (isAll) isAll.text = isAll.text.replace('artboards', 'doc layers');
        nameInp.text = !isEmpty(abLayerTmpInp) ? abLayerTmpInp : getPlaceholder();
        isEditAb = false;
      };

      abRb.onClick = function () {
        if (!isEditAb) abLayerTmpInp = nameInp.text;
        if (isAll) isAll.text = isAll.text.replace('doc layers', 'artboards');
        nameInp.text = !isEmpty(abTmpInp) ? abTmpInp : getPlaceholder();
        isEditAb = true;
      };
    }

    copyright.addEventListener('mousedown', function () {
      openURL('https://github.com/creold');
    });

    cancel.onClick = function () {
      win.close();
    };

    ok.onClick = function () {
      var name = nameInp.text;
      var replc = !isUndefined(replcInp) ? replcInp.text : '';
      var startNum = !isUndefined(countInp) ? convertToInt(countInp.text, 1) : 1;

      switch (selItems.length) {
        case 0:
          if (isAll && isAll.value) {
            if (abRb && abRb.value) replaceInAll(doc.artboards, replc, name);
            else replaceInAll(doc.layers, replc, name);
          } else {
            if (!isEmpty(replc)) {
              if (abRb && abRb.value) actAb.name = safeReplaceAll(actAb.name, replc, name);
              else actLayer.name = safeReplaceAll(actLayer.name, replc, name);
            } else if (!isEmpty(name)) {
              if (abRb && abRb.value) actAb.name = name;
              else actLayer.name = name;
            }
          }
          break;
        case 1:
          if (selRb && selRb.value) {
            if (!isUndefined(isReplcSym) && isReplcSym.value && !isEmpty(name) && isSymbol(selItems[0])) {
              selItems[0].symbol.name = name;
            }
            if (!isEmpty(name)) selItems[0].name = name;
          } else if (!isEmpty(name)) {
            getTopLayer(selItems[0]).name = name;
          }
          break;
        default:
          if (!isUndefined(selRb) && selRb.value) {
            rename(selItems, name, replc, startNum, PH);
          } else if (!isEmpty(name)) {
            rename(uniqLayers, name, replc, startNum, PH);
          }
          break;
      }

      if (parseInt(app.version, 10) <= 23 && selItems.length && selRb && selRb.value) {
        reloadLayers();
      }

      saveSettings();
      win.close();
    };

    function getPlaceholder() {
      var str = '';
      switch (selItems.length) {
        case 0:
          str = (abRb && abRb.value) ? actAb.name : actLayer.name;
          break;
        case 1:
          var item = selItems[0];
          if (layerRb && layerRb.value) {
            str = getTopLayer(item).name;
          } else if (isSymbol(item) && item.name === '') {
            str = item.symbol.name;
          } else {
            str = item.name;
          }
          break;
      }
      return str;
    }

    function putPlaceholder(label, size, parent, value) {
      var ph = parent.add('button', size, label);
      ph.onClick = function () {
        nameInp.text += value;
        nameInp.active = true;
      };
    }

    function shiftInputNumValue(item) {
      item.addEventListener('keydown', function (kd) {
        var step = ScriptUI.environment.keyboardState.shiftKey ? 10 : 1;
        if (kd.keyName === 'Down') {
          this.text = String(Number(this.text) - step);
          kd.preventDefault();
        }
        if (kd.keyName === 'Up') {
          this.text = String(Number(this.text) + step);
          kd.preventDefault();
        }
      });
    }

    function saveSettings() {
      try {
        var folderObj = new Folder(SETTINGS.folder);
        if (!folderObj.exists) folderObj.create();
        var fileObj = new File(SETTINGS.folder + SETTINGS.name);
        fileObj.encoding = 'UTF-8';
        fileObj.open('w');
        var pref = {};
        if (!isUndefined(selRb)) pref.selection = selRb.value;
        if (!isUndefined(abRb)) pref.artboard = abRb.value;
        if (!isUndefined(replcInp)) pref.pattern = replcInp.text;
        if (!isUndefined(countInp)) pref.number = countInp.text;
        if (!isUndefined(isAll)) pref.layers = isAll.value;
        fileObj.write(pref.toSource());
        fileObj.close();
      } catch (e) {}
    }

    function loadSettings() {
      try {
        var fileObj = new File(SETTINGS.folder + SETTINGS.name);
        if (!fileObj.exists) return;
        fileObj.encoding = 'UTF-8';
        fileObj.open('r');
        var raw = fileObj.readln();
        fileObj.close();
        if (!raw) return;
        var pref = (new Function('return ' + raw))();
        if (!pref) return;
        if (!isUndefined(selRb) && !isUndefined(pref.selection)) {
          pref.selection ? (selRb.value = true) : (layerRb.value = true);
        }
        if (!isUndefined(abRb) && !isUndefined(pref.artboard)) {
          pref.artboard ? (abRb.value = true) : (layerRb.value = true);
        }
        if (!isUndefined(replcInp) && !isUndefined(pref.pattern)) {
          replcInp.text = pref.pattern;
        }
        if (!isUndefined(countInp) && !isUndefined(pref.number)) {
          countInp.text = String(convertToInt(pref.number, 1));
        }
        if (!isUndefined(isAll) && !isUndefined(pref.layers)) {
          isAll.value = !!pref.layers;
        }
      } catch (e) {}
    }

    win.center();
    win.show();
  }

  function getSelectedPageItems() {
    var out = [];
    try {
      if (!app.documents.length) return out;
      var sel = app.activeDocument.selection;
      if (!sel || sel.typename === 'TextRange') return out;
      for (var i = 0; i < sel.length; i++) {
        if (sel[i] && typeof sel[i].name === 'string') out.push(sel[i]);
      }
    } catch (e) {}
    return out;
  }

  function getUniqueLayers(collection) {
    if (!collection || !collection.length) return [];
    var seen = [];
    var out = [];
    for (var i = 0; i < collection.length; i++) {
      var top = getTopLayer(collection[i]);
      var already = false;
      for (var j = 0; j < seen.length; j++) {
        if (seen[j] === top) {
          already = true;
          break;
        }
      }
      if (!already) {
        seen.push(top);
        out.push(top);
      }
    }
    return out;
  }

  function getTopLayer(item) {
    if (!item || !item.parent) return item;
    if (item.parent.typename === 'Document') return item;
    return getTopLayer(item.parent);
  }

  function replaceInAll(collection, pattern, replc) {
    if (isEmpty(pattern)) return;
    for (var i = 0, len = collection.length; i < len; i++) {
      var item = collection[i];
      if (item.typename === 'Layer' && item.layers && item.layers.length > 0) {
        replaceInAll(item.layers, pattern, replc);
      }
      item.name = safeReplaceAll(item.name, pattern, replc);
    }
  }

  function rename(target, pattern, replc, counter, ph) {
    var min = convertToInt(counter, 1);
    var max = target.length + min - 1;
    var padLen = String(Math.abs(max)).length;

    for (var i = 0, len = target.length; i < len; i++) {
      var item = target[i];
      var newName = safeReplaceAll(pattern, ph.name, item.name);

      newName = safeReplaceAll(newName, ph.numUp, fillZero(min + i, padLen));
      newName = safeReplaceAll(newName, ph.numDown, fillZero(max - i, padLen));

      if (!isEmpty(replc)) {
        item.name = safeReplaceAll(item.name, replc, newName);
      } else {
        item.name = newName;
      }
    }
  }

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function safeReplaceAll(str, pattern, replc) {
    var s = String(str === undefined || str === null ? '' : str);
    var p = String(pattern === undefined || pattern === null ? '' : pattern);
    var r = String(replc === undefined || replc === null ? '' : replc);
    if (!p.length) return s;
    return s.replace(new RegExp(escapeRegExp(p), 'g'), r);
  }

  function convertToInt(str, def) {
    var cleaned = String(str === undefined || str === null ? '' : str).replace(/[^\d-]/g, '');
    var parsed = parseInt(cleaned, 10);
    if (isNaN(parsed)) return parseInt(def, 10) || 1;
    return parsed;
  }

  function isSymbol(item) {
    return !!item && item.typename === 'SymbolItem';
  }

  function isEmpty(str) {
    return !str || !String(str).length;
  }

  function fillZero(number, size) {
    var num = parseInt(number, 10) || 0;
    var minus = num < 0 ? '-' : '';
    var str = '00000000000' + Math.abs(num);
    return minus + str.slice(Math.max(0, str.length - size));
  }

  function isUndefined(el) {
    return typeof el === 'undefined';
  }

  function reloadLayers() {
    app.executeMenuCommand('AdobeLayerPalette1');
    redraw();
    app.executeMenuCommand('AdobeLayerPalette1');
  }

  function openURL(url) {
    var html = new File(Folder.temp.absoluteURI + '/aisLink.html');
    html.open('w');
    html.write('<html><head><META HTTP-EQUIV=Refresh CONTENT="0; URL=' + url + '"></head><body></body></html>');
    html.close();
    html.execute();
  }

  try {
    main();
  } catch (e) {
    alert('Rename Items Error:\n' + e.message + (e.line ? ' (Line ' + e.line + ')' : ''));
  }
})();
