const assert = require('node:assert/strict');
const { test } = require('node:test');
const { guardV1, guardV1Dashboard, guardV1Page } = require('../scripts/rollback-v1-guard');

test('V1 rollback disables legacy crowd sharing and preserves adjacent routes', () => {
  const route = [
    "app.get('/responses/crowd', async (req, res) => {",
    '  res.json(await DB.getCrowdResponses(auth.user.id));',
    '});',
    '',
    "app.post('/responses', save);"
  ].join('\r\n');
  const guarded = guardV1(route);
  assert.match(guarded, /getUserFromAuth/);
  assert.match(guarded, /res\.json\(\[\]\)/);
  assert.doesNotMatch(guarded, /DB\.getCrowdResponses/);
  assert.ok(guarded.endsWith("app.post('/responses', save);"));
  assert.throws(() => guardV1(guarded), /differs/);
  assert.throws(() => guardV1(route + route), /exactly one/);
});

test('rollback pages request fresh builder and dashboard assets', () => {
  const page = '<script src="script.js?v=5"></script><script src="dashboard.js?v=5"></script>';
  const guarded = guardV1Page(page);
  assert.match(guarded, /script\.js\?v=rollback-cache-1/);
  assert.match(guarded, /dashboard\.js\?v=rollback-cache-1/);
  assert.throws(() => guardV1Page('<script src="different.js"></script>'), /archived builder/);
});

test('rollback dashboard defers legacy letter migration without reading browser responses', () => {
  const dashboard = [
    "  const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'",
    "    ? 'http://localhost:3050'",
    "    : (window.ENV_API_BASE !== undefined ? window.ENV_API_BASE : '');",
    '  function migrateSavedLetters() {',
    "    const responses = localStorage.getItem('responses');",
    '  }',
    '  function render() {}'
  ].join('\n');
  const guarded = guardV1Dashboard(dashboard);
  assert.match(guarded, /migrateSavedLetters\(\)[\s\S]*?return 0;/);
  assert.match(guarded, /const API_BASE = '';/);
  assert.match(guarded, /function render\(\) \{\}/);
  assert.doesNotMatch(guarded, /localStorage\.getItem/);
});
