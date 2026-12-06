'use strict';

// Linux additions to Linear's application menu.
//
// Linear rebuilds its menu whenever its state changes and installs it with
// Menu.setApplicationMenu. Wrapping that call adds our items to every
// version of the menu without patching how Linear builds it, which changes
// between releases.

const { Menu, MenuItem, dialog } = require('electron');
const links = require('./links.js');

const LINKS_LABEL = 'Open Linear Links in This App';

function linksItem() {
  return new MenuItem({
    label: LINKS_LABEL,
    type: 'checkbox',
    checked: links.isOn(),
    // Electron flips `checked` before calling this.
    click: (item) => {
      links.setOn(item.checked).then(
        (state) => (item.checked = state),
        (error) => {
          item.checked = links.isOn();
          dialog.showErrorBox("Couldn't change how links open", error.message);
        },
      );
    },
  });
}

// Adds the items to the File menu (the first submenu if Linear renames it).
function addLinuxItems(menu) {
  const file = menu.items.find((i) => i.label === 'File' && i.submenu) ?? menu.items.find((i) => i.submenu);
  file?.submenu.append(new MenuItem({ type: 'separator' }));
  file?.submenu.append(linksItem());
  return menu;
}

function install() {
  const setApplicationMenu = Menu.setApplicationMenu;
  Menu.setApplicationMenu = function (menu) {
    return setApplicationMenu.call(this, menu ? addLinuxItems(menu) : menu);
  };
}

module.exports = { install, addLinuxItems, LINKS_LABEL };
