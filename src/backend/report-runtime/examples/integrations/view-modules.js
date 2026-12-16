'use strict';

// Only the host supplies these scripts, through the extension API or an explicit file selection.
function viewScripts(modules = [], nonce = '') {
  return modules
    .map((source) => {
      const script = '((registerView) => {\n' + source + '\n})(ViewerUI.registerView);';
      return (
        '<script' +
        (nonce ? ' nonce="' + nonce + '"' : '') +
        '>' +
        script.replace(/<\/script/gi, '<\\/script') +
        '</script>'
      );
    })
    .join('');
}

module.exports = { viewScripts };
