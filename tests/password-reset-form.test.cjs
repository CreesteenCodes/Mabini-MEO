const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<div id="root"></div>', { url: 'https://preview.example/reset-password?token=test' });
Object.assign(global, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true });
const React = require('react');
const { act } = require('react-dom/test-utils');
const { createRoot } = require('react-dom/client');
function load(file, mocks = {}) {
  const filename = path.resolve(file), mod = new Module(filename, module); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const original = mod.require.bind(mod); mod.require = name => Object.hasOwn(mocks, name) ? mocks[name] : original(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
  return mod.exports;
}
const policy = load('src/lib/password-policy.ts');
const page = load('src/app/reset-password/page.tsx', { 'next/navigation': { useSearchParams: () => new URLSearchParams('token=test') }, '../../imports/Municipality of Mabini.jpg': { default: { src: '/image.jpg' } }, '@/lib/password-policy': policy });
const root = createRoot(document.getElementById('root'));
after(() => { act(() => root.unmount()); dom.window.close(); });
test('reset form rejects a password without punctuation before making a request', async () => {
  let requests = 0; const original = global.fetch;
  global.fetch = async () => { requests++; return { ok: true, json: async () => ({ message: 'Updated' }) }; };
  try {
    await act(async () => root.render(React.createElement(page.default)));
    const input = document.querySelector('input[placeholder="New password"]');
    const change = async value => act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new window.Event('input', { bubbles: true })); });
    await change('password123');
    await act(async () => document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
    assert.match(document.querySelector('[role=alert]').textContent, /special character/i);
    assert.equal(requests, 0);
    await change('password123!');
    await act(async () => document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
    assert.equal(requests, 1); assert.match(document.querySelector('[role=status]').textContent, /Updated/);
  } finally { global.fetch = original; }
});
