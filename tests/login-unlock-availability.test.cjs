const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

test('unlock is enabled only for the currently entered locked account', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.test/' });
  Object.assign(global, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true });
  const React = require('react');
  const { act } = require('react-dom/test-utils');
  const { createRoot } = require('react-dom/client');
  const filename = path.resolve('src/app/components/LoginPage.tsx');
  const mod = new Module(filename, module); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = mod.require.bind(mod);
  mod.require = name => name.startsWith('../../imports/') ? { default: { src: '/image.png' } } : originalRequire(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
  const oldFetch = global.fetch;
  let masterLocked = false;
  global.fetch = async url => ({ ok: true, json: async () => url.includes('master-lock-status') ? { locked: masterLocked && url.includes('lockeduser'), retryAfterSeconds: 60 } : { locked: { lockeduser: 60 } } });
  const root = createRoot(document.getElementById('root'));
  const unlock = () => [...document.querySelectorAll('button')].find(b => b.textContent.includes('Account locked? Unlock with master code'));
  const setInput = async (input, value) => act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new window.Event('input', { bubbles: true })); });
  try {
    await act(async () => root.render(React.createElement(mod.exports.LoginPage, { onLogin() {} })));
    assert.equal(unlock().disabled, true);
    const username = document.querySelector('input[autocomplete="username"]');
    await setInput(username, 'lockeduser');
    await act(async () => new Promise(resolve => setTimeout(resolve, 300)));
    assert.equal(unlock().disabled, false);
    masterLocked = true;
    await act(async () => window.dispatchEvent(new window.Event('focus')));
    assert.match(unlock().textContent, /Master code locked/);
    assert.equal(unlock().disabled, true);
    masterLocked = false;
    await act(async () => window.dispatchEvent(new window.Event('focus')));
    await act(async () => unlock().click());
    const dialogInput = document.querySelector('#unlock-username');
    await setInput(dialogInput, 'otheruser');
    assert.equal([...document.querySelectorAll('button')].find(b => b.textContent === 'Unlock account').disabled, true);
    await act(async () => document.querySelector('[aria-label="Close unlock dialog"]').click());
    assert.equal(unlock().disabled, true);
    assert.doesNotMatch(unlock().textContent, /Master code locked/);
  } finally { await act(async () => root.unmount()); global.fetch = oldFetch; dom.window.close(); }
});
