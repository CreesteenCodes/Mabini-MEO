const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
function load(file, mocks) {
  const filename = path.resolve(file), mod = new Module(filename, module);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const original = mod.require.bind(mod); mod.require = name => Object.hasOwn(mocks, name) ? mocks[name] : original(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, filename);
  return mod.exports;
}
function setup() {
  const state = { accounts: {}, configured: true, failStatus: false, unlocks: 0, sets: 0, admin: false };
  const account = key => state.accounts[key] ||= { count: 0, locked: false };
  const db = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.configured ? { key: 'master_unlock_code_hash' } : null }) }) }) }),
    rpc: async (name, args) => {
      if (name === 'master_code_account_lock_status') { const entry = account(args.p_identifier); return state.failStatus ? { error: 'down' } : { data: { locked: entry.locked, retry_after_seconds: entry.locked ? 900 : 0 } }; }
      if (name === 'attempt_master_code_for_account') {
        const entry = account(args.p_identifier);
        if (entry.locked) return { data: { valid: false, locked: true, retry_after_seconds: 900 } };
        if (args.p_code === 'correct') { entry.count = 0; return { data: { valid: true, locked: false } }; }
        entry.count++;
        if (entry.count >= 3) { entry.locked = true; return { data: { valid: false, locked: true, retry_after_seconds: 900 } }; }
        return { data: { valid: false, locked: false, attempts_remaining: 3 - entry.count } };
      }
      if (name === 'is_login_locked') return { data: [{ locked: true }] };
      if (name === 'unlock_account') { state.unlocks++; return { data: null }; }
      if (name === 'set_master_code') { state.sets++; return { data: null }; }
      throw Error(`unexpected rpc ${name}`);
    },
  };
  const auth = () => state.admin ? { profile: { roleDb: 'head_engineer', username: 'Head' }, userId: 'u', admin: db } : null;
  const route = load('src/app/api/auth/unlock/route.ts', { 'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status || 200 }) } }, '@/lib/supabase': { createAdminClient: () => db }, '@/lib/api': { requireAuth: async () => auth(), withRefresh: res => res }, '@/lib/supabase-data': { addActivityLog: async () => {} }, '@/lib/master-code-account': { masterCodeAccountKey: async (_admin, key) => key.trim().toLowerCase() } });
  return { state, route };
}
const req = body => ({ json: async () => body });
test('three failures lock only that account and success resets its own failures', async () => {
  const { state, route } = setup();
  const attempt = (masterCode, username = 'one') => route.POST(req({ username, masterCode }));
  assert.equal((await attempt('wrong')).status, 401);
  assert.equal((await attempt('correct')).status, 200);
  assert.equal((await attempt('wrong')).status, 401);
  assert.equal((await attempt('wrong')).status, 401);
  const locked = await attempt('wrong'); assert.equal(locked.status, 423); assert.equal(locked.body.retryAfterSeconds, 900);
  assert.equal((await attempt('correct')).status, 423);
  assert.equal((await attempt('correct', 'another')).status, 200);
  assert.equal(state.accounts.another.locked, false);
  state.admin = true;
  assert.equal((await route.POST(req({ username: 'one' }))).status, 423);
});
test('changing master code uses the signed-in account and fails closed on errors', async () => {
  const { state, route } = setup(); state.admin = true;
  const change = currentPassword => route.PATCH(req({ currentPassword, newPassword: 'new-password' }));
  assert.equal((await change('bad')).status, 401);
  assert.equal((await change('bad')).status, 401);
  assert.equal((await change('bad')).status, 423);
  assert.equal((await change('correct')).status, 423);
  assert.equal((await route.POST(req({ username: 'one', masterCode: 'correct' }))).status, 200);
  state.failStatus = true;
  assert.equal((await route.POST(req({ username: 'one', masterCode: 'correct' }))).status, 503);
  assert.equal((await change('correct')).status, 503);
});
test('database migration serializes attempts and restricts access to service role', () => {
  const sql = fs.readFileSync('supabase/migrations/20261127_master_code_account_lockout.sql', 'utf8');
  assert.match(sql, /for update/i); assert.match(sql, /interval '15 minutes'/); assert.match(sql, /failures >= 3/);
  assert.match(sql, /revoke all on function public\.attempt_master_code_for_account\(text, text\) from public, anon, authenticated/);
});

test('login lockout uses a fixed duration, not an escalating multiplier', () => {
  const sql = fs.readFileSync('supabase/migrations/20261128_fixed_login_lockout_duration.sql', 'utf8');
  assert.match(sql, /make_interval\(mins => p_lock_minutes\)/);
  assert.doesNotMatch(sql, /lockout_count\s*\*\s*p_lock_minutes/);
  assert.match(sql, /where identifier = v_key for update/i);
});
