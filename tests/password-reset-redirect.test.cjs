const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.resolve('src/app/api/auth/request-password-reset/route.ts');
const mod = new Module(filename, module); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
const redirects = [];
const mocks = { 'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status || 200 }) } }, '@/lib/supabase': { createAnonClient: () => ({ auth: { resetPasswordForEmail: async (email, options) => { redirects.push({email, ...options}); return {}; } } }) } };
const original = mod.require.bind(mod); mod.require = name => Object.hasOwn(mocks, name) ? mocks[name] : original(name);
mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
const request = url => ({ url, json: async () => ({email: 'user@example.com'}) });
test('reset links use only a Vercel-provided preview host, never an arbitrary host', async () => {
  const previous = { ...process.env };
  try {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://production.example';
    process.env.VERCEL_ENV = 'preview';
    process.env.VERCEL_BRANCH_URL = 'branch.example';
    process.env.VERCEL_URL = 'deployment.example';
    await mod.exports.POST(request('https://branch.example/api/auth/request-password-reset'));
    await mod.exports.POST(request('https://deployment.example/api/auth/request-password-reset'));
    await mod.exports.POST(request('https://evil.example/api/auth/request-password-reset'));
    process.env.VERCEL_ENV = 'production';
    await mod.exports.POST(request('https://branch.example/api/auth/request-password-reset'));
    assert.deepEqual(redirects.map(item => item.redirectTo), ['https://branch.example/reset-password', 'https://production.example/reset-password', 'https://production.example/reset-password', 'https://production.example/reset-password']);
  } finally { process.env = previous; }
});
