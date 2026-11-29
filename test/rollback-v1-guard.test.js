const assert = require('node:assert/strict');
const { test } = require('node:test');
const { guardV1 } = require('../scripts/rollback-v1-guard');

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
