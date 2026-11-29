const { bad, text } = require('../jobs/listing');

const roles = ['org-admin', 'manager', 'consultant', 'client'];
const administrators = ['org-admin', 'manager'];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function email(value) {
  const address = text(value, 'Account email', 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw bad('Enter the member’s VitaePro account email.');
  return address;
}
function canManage(actor, role, unit) {
  if (!actor?.active || !roles.includes(role)) return false;
  if (actor.role === 'org-admin') return role !== 'org-admin';
  return actor.role === 'manager' && ['consultant','client'].includes(role) &&
    Boolean(unit) && actor.unitId === unit;
}
function canAssign(actor, consultant, client) {
  return Boolean(consultant?.active && client?.active && consultant.role === 'consultant' && client.role === 'client' &&
    consultant.unitId && consultant.unitId === client.unitId && canManage(actor, 'client', client.unitId));
}
function canReadClient(consultant, client, assignment) {
  return Boolean(consultant?.active && client?.active && consultant.role === 'consultant' && client.role === 'client' &&
    consultant.unitId && consultant.unitId === client.unitId && assignment?.consent);
}
module.exports = { roles, administrators, uuid, email, canManage, canAssign, canReadClient };
