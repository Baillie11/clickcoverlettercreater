const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const origin = new URL(process.argv[2]);
if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || !origin.port ||
    origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
  throw new Error('Supply an isolated loopback origin, such as http://127.0.0.1:53100');
}

async function request(route, { token, method = 'GET', body } = {}) {
  const headers = { ...(token && { Authorization: 'Bearer ' + token }) };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(route, origin), {
    method, headers, body: body && JSON.stringify(body), redirect: 'manual',
    signal: AbortSignal.timeout(8000)
  });
  const data = await response.json();
  return { status: response.status, data };
}

async function seedUsers(count) {
  const users = [];
  for (let index = 0; index < count; index++) {
    const account = await request('/auth/register', {
      method: 'POST', body: { username: 'load-' + randomUUID() + '@example.invalid', password: randomUUID() }
    });
    assert.equal(account.status, 200);
    const { token } = account.data;
    const profile = await request('/api/career-profile', {
      method: 'PUT', token, body: { revision: 0, verified: true, profile: {
        identity: { firstName: 'Load fixture' },
        directions: [{ title: 'Customer Support Officer' }],
        career: { skills: 'Customer service, rostering, incident reporting' }
      } }
    });
    assert.equal(profile.status, 200);
    for (let fixture = 0; fixture < 6; fixture++) {
      const vacancy = await request('/api/jobs/providers/manual/import', {
        method: 'POST', token, body: {
          title: 'Customer Support Officer', employer: 'Example Employer ' + fixture,
          location: 'Brisbane', originalUrl: 'https://example.invalid/vacancy/' + fixture,
          description: 'Support service enquiries, keep roster records, and report incidents to the shift supervisor.',
          essential: ['Customer service'], skills: ['Customer service'], closing: '2099-01-20'
        }
      });
      assert.equal(vacancy.status, 200);
      const response = await request('/responses', {
        method: 'POST', token, body: {
          id: randomUUID(), text: 'Synthetic customer service response ' + fixture,
          category: 'user', userCreated: true, tags: ['Customer service']
        }
      });
      assert.equal(response.status, 201);
    }
    users.push({ token, writes: [] });
  }
  return users;
}

const traffic = [
  '/api/career-profile', '/responses', '/applications', '/api/jobs/settings',
  '/api/jobs?view=all', '/api/response-library/personal', '/api/career-profile', '/applications',
  '/responses', '/applications'
];

async function runPhase(users, concurrency, seconds, writeTraffic) {
  const timings = [];
  const byRoute = {};
  const failures = {};
  let sequence = 0;
  const start = performance.now();
  const stop = start + seconds * 1000;
  await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
    const user = users[worker % users.length];
    while (performance.now() < stop) {
      const routeIndex = sequence++ % traffic.length;
      const write = writeTraffic && routeIndex === traffic.length - 1;
      const route = traffic[routeIndex];
      const id = write ? randomUUID() : '';
      const options = write ? {
        token: user.token, method: 'POST',
        body: { id, role: 'Synthetic applicant', company: 'Example Company', status: 'Draft' }
      } : { token: user.token };
      const key = (options.method || 'GET') + ' ' + route;
      const before = performance.now();
      try {
        const result = await request(route, options);
        if (result.status === (write ? 201 : 200)) {
          if (write) user.writes.push(id);
        } else {
          const failure = key + ' HTTP ' + result.status;
          failures[failure] = (failures[failure] || 0) + 1;
        }
      } catch (error) {
        const failure = key + ' ' + error.name;
        failures[failure] = (failures[failure] || 0) + 1;
      }
      const elapsed = performance.now() - before;
      timings.push(elapsed);
      (byRoute[key] ||= []).push(elapsed);
    }
  }));
  const rounded = value => Math.round(value * 10) / 10;
  const stats = values => {
    values.sort((first, second) => first - second);
    return {
      count: values.length, p95Ms: rounded(values[Math.ceil(values.length * .95) - 1]),
      p99Ms: rounded(values[Math.ceil(values.length * .99) - 1])
    };
  };
  const errors = Object.values(failures).reduce((total, count) => total + count, 0);
  return {
    concurrency, writeTraffic, ...stats(timings),
    perSecond: rounded(timings.length * 1000 / (performance.now() - start)), errors, failures,
    routes: Object.fromEntries(Object.entries(byRoute).map(([route, values]) => [route, stats(values)]))
  };
}

async function main() {
  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.database, 'mysql', 'Load tests require an isolated MariaDB-backed instance');
  const users = await seedUsers(12);
  const phases = [];
  for (const [concurrency, seconds, writeTraffic] of [[10, 10, false], [40, 30, true], [100, 30, true]]) {
    const phase = await runPhase(users, concurrency, seconds, writeTraffic);
    phases.push(phase);
    console.log(JSON.stringify(phase));
  }
  const allWrites = new Set(users.flatMap(user => user.writes));
  assert(allWrites.size, 'Expected acknowledged application writes');
  for (const user of users) {
    const result = await request('/applications', { token: user.token });
    assert.equal(result.status, 200);
    const visible = result.data.filter(application => allWrites.has(application.id));
    assert.deepEqual(new Set(visible.map(application => application.id)), new Set(user.writes));
    assert.equal(visible.length, user.writes.length);
    assert(visible.every(application => application.status === 'Draft'));
  }
  console.log(JSON.stringify({ verifiedDrafts: allWrites.size, users: users.length }));
  if (phases.some(phase => phase.errors)) process.exitCode = 1;
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
