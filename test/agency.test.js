const assert = require('node:assert/strict');
const { test } = require('node:test');
const { email, canManage, canAssign, canReadClient } = require('../agency/policy');
const manager = { role: 'manager', active: true, unitId: 'north' };
const consultant = { role: 'consultant', active: true, unitId: 'north' };
const client = { role: 'client', active: true, unitId: 'north' };

test('agency management cannot escalate or cross a manager unit', () => {
  assert.equal(canManage(manager, 'consultant', 'north'), true);
  assert.equal(canManage(manager, 'manager', 'north'), false);
  assert.equal(canManage(manager, 'consultant', 'south'), false);
  assert.equal(canManage({ role: 'org-admin', active: true }, 'org-admin', null), false);
  assert.equal(canAssign(manager, consultant, client), true);
  assert.equal(canAssign(manager, consultant, { ...client, unitId: 'south' }), false);
  assert.equal(canAssign(manager, consultant, { ...client, active: false }), false);
});

test('consultant summary requires current assignment, consent, role and same unit', () => {
  assert.equal(canReadClient(consultant, client, { consent: 1 }), true);
  assert.equal(canReadClient(consultant, client, { consent: 0 }), false);
  assert.equal(canReadClient(manager, client, { consent: 1 }), false);
  assert.equal(canReadClient(consultant, { ...client, unitId: 'south' }, { consent: 1 }), false);
  assert.equal(email(' CANDIDATE@EXAMPLE.invalid '), 'candidate@example.invalid');
  assert.throws(() => email('CANDIDATE'), /account email/);
});
