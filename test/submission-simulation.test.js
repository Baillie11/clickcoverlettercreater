const assert = require('node:assert/strict');
const { test } = require('node:test');
const { enabled, adapters, simulator } = require('../preparation/adapters');
const { policyFrom, monday, inScope } = require('../preparation/simulation');

test('only the local development simulator can submit', () => {
  const env = { NODE_ENV: 'development', HOST: '127.0.0.1', MYSQL_HOST: '127.0.0.1', MYSQL_DATABASE: 'vitaepro_test',
    VP_SIMULATED_SUBMISSIONS: 'true' };
  assert.equal(enabled(env), true);
  assert.equal(enabled({ ...env, NODE_ENV: 'production' }), false);
  assert.equal(enabled({ ...env, MYSQL_HOST: 'db.example' }), false);
  assert.equal(enabled({ ...env, MYSQL_DATABASE: 'production' }), false);
  assert.deepEqual(adapters(true).filter(adapter => adapter.submit).map(adapter => adapter.id), ['simulator']);
  assert.equal(adapters(false).some(adapter => adapter.submit), false);
});

test('receipt verification distinguishes success, rejection and uncertainty', () => {
  for (const outcome of ['verified','rejected','uncertain']) {
    const evidence = simulator.submit('attempt', 'manifest', outcome);
    assert.equal(simulator.verify({ id:'attempt', manifestHash:'manifest', ...evidence }), outcome);
    assert.equal(simulator.verify({ id:'attempt', manifestHash:'changed', ...evidence }), 'uncertain');
  }
});

test('Autopilot is off by default and requires a scoped, consented policy', () => {
  assert.equal(policyFrom().mode, 'manual');
  assert.equal(policyFrom().paused, true);
  assert.throws(() => policyFrom({ mode:'autopilot', providers:['manual'] }), /consent/);
  assert.throws(() => policyFrom({ mode:'autopilot', consent:true }), /source type/);
  const config = policyFrom({ mode:'autopilot', consent:true, paused:false, providers:['manual'], locations:['Brisbane'],
    industries:['Services'], excludedEmployers:['Fixture Excluded'] });
  assert.equal(inScope(config, { provider:'manual', location:'Brisbane', industry:'services', employer:'Fixture' }), true);
  assert.equal(inScope(config, { provider:'manual', location:'Brisbane', industry:'services', employer:'Fixture Excluded' }), false);
  assert.equal(monday('2026-11-29'), '2026-11-23');
});
