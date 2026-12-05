const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const mod = {};
new Function('exports', ts.transpileModule(fs.readFileSync('src/lib/profile.ts', 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(mod);
test('titles remain optional for existing profiles and exports can omit them', () => {
  for (const title of ['นาย', 'นางสาว', 'นาง']) assert.equal(mod.formatUserName({title,fullName:' สมชาย ใจดี '}), title+'สมชาย ใจดี');
  assert.equal(mod.formatUserName({title:'นาย',fullName:'สมชาย ใจดี'}, false), 'สมชาย ใจดี');
  assert.equal(mod.formatUserName({fullName:'สมชาย ใจดี'}), 'สมชาย ใจดี');
  assert.equal(mod.isProfileComplete({fullName:'สมชาย ใจดี',studentId:'12345',year:1}), true);
});
