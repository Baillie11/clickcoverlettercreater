const { createHash } = require('node:crypto');
const { bad } = require('../jobs/listing');

function enabled(env) {
  return env.VP_SIMULATED_SUBMISSIONS === 'true' &&
    env.NODE_ENV === 'development' && env.HOST === '127.0.0.1' && env.MYSQL_HOST === '127.0.0.1' &&
    /^vitaepro_(?:test|restore)(?:_[a-z0-9]+)?$/.test(env.MYSQL_DATABASE || '');
}

const capabilities = { submit: true, verify: true, simulated: true };
const outcomes = ['verified', 'uncertain', 'rejected'];
const simulator = {
  id: 'simulator',
  capabilities,
  submit(id, manifestHash, outcome) {
    if (!outcomes.includes(outcome)) throw bad('Choose a simulator outcome.');
    return { receipt: this.receipt(id, manifestHash), outcome };
  },
  receipt(id, manifestHash) {
    return 'SIM-' + createHash('sha256').update(id + ':' + manifestHash).digest('hex').slice(0, 24);
  },
  verify(attempt) {
    if (attempt.receipt !== this.receipt(attempt.id, attempt.manifestHash)) return 'uncertain';
    return attempt.outcome;
  }
};

function adapters(available) {
  return [
    { id: simulator.id, label: 'Local simulator', available, ...capabilities, submit: available, verify: available },
    ...['SEEK', 'Indeed', 'Jora', 'LinkedIn', 'CareerOne', 'Employer portals'].map(label => ({
      id: label.toLowerCase().replaceAll(' ', '-'), label, available: false, submit: false, verify: false, simulated: false
    }))
  ];
}

module.exports = { enabled, adapters, simulator };
