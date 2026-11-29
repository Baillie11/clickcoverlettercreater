const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const origin = new URL(process.argv[2]);
const sustained = process.argv[3] === '--sustained';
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

const occupations = [
  { title: 'Customer Support Officer', location: 'Brisbane', industry: 'Services', skills: ['Customer service', 'Rostering'] },
  { title: 'Accounts Assistant', location: 'Melbourne', industry: 'Finance', skills: ['Bookkeeping', 'Reconciliation'] },
  { title: 'Warehouse Coordinator', location: 'Perth', industry: 'Logistics', skills: ['Inventory control', 'Dispatch'] },
  { title: 'Administration Officer', location: 'Sydney', industry: 'Administration', skills: ['Scheduling', 'Records management'] }
];

async function seedUsers(count) {
  const users = [];
  const seeded = { profiles: 0, responses: 0, vacancyLinks: 0, applications: 0 };
  for (let index = 0; index < count; index++) {
    const account = await request('/auth/register', {
      method: 'POST', body: { username: 'load-' + randomUUID() + '@example.invalid', password: randomUUID() }
    });
    assert.equal(account.status, 200);
    const { token } = account.data;
    const profileFixture = occupations[index % occupations.length];
    const profile = await request('/api/career-profile', {
      method: 'PUT', token, body: { revision: 0, verified: true, profile: {
        identity: { firstName: 'Load fixture' },
        directions: [{ title: profileFixture.title }],
        career: { skills: profileFixture.skills.join(', ') },
        preferences: { discoveryMode: ['strict', 'related', 'explore'][index % 3] }
      } }
    });
    assert.equal(profile.status, 200);
    seeded.profiles++;
    const cohort = index % 8 === 0 ? 2 : index % 3 === 0 ? 1 : 0;
    const vacancies = sustained ? [18, 45, 95][cohort] : 6;
    const responses = sustained ? [16, 36, 80][cohort] : 6;
    const applications = sustained ? [12, 30, 65][cohort] : 0;
    const jobs = async () => {
      for (let fixture = 0; fixture < vacancies; fixture++) {
        const occupation = occupations[(index + fixture) % occupations.length];
        const vacancy = await request('/api/jobs/providers/manual/import', {
          method: 'POST', token, body: {
            ...occupation, employer: 'Example Employer ' + fixture,
            originalUrl: 'https://example.invalid/vacancy/' + index + '/' + fixture,
            workArrangement: ['onsite', 'hybrid', 'remote'][fixture % 3],
            description: ('Example responsibilities include ' + occupation.skills.join(' and ') +
              '. Maintain accurate records, escalate issues, meet deadlines and communicate with stakeholders. ').repeat(4),
            essential: occupation.skills, closing: '2099-01-20'
          }
        });
        assert.equal(vacancy.status, 200);
        assert.equal(vacancy.data.created, 1);
        seeded.vacancyLinks++;
      }
    };
    const library = async () => {
      for (let fixture = 0; fixture < responses; fixture++) {
        const response = await request('/responses', {
          method: 'POST', token, body: {
            id: randomUUID(), text: 'Synthetic example ' + fixture + '. ' +
              ('I coordinated a team task and measured delivery times to improve ' + profileFixture.skills[fixture % 2] + '. ').repeat(4),
            category: 'user', userCreated: true, tags: [profileFixture.skills[fixture % 2]]
          }
        });
        assert.equal(response.status, 201);
        seeded.responses++;
      }
    };
    const tracker = async () => {
      for (let fixture = 0; fixture < applications; fixture++) {
        const application = await request('/applications', {
          method: 'POST', token, body: {
            id: randomUUID(), company: 'Example Employer ' + fixture, role: profileFixture.title,
            status: ['Draft', 'Applied', 'Interview Scheduled', 'Rejected'][fixture % 4],
            notes: 'Synthetic timeline example ' + fixture
          }
        });
        assert.equal(application.status, 201);
        seeded.applications++;
      }
    };
    await Promise.all([jobs(), library(), tracker()]);
    users.push({ token, writes: [] });
    if (sustained && users.length % 24 === 0) console.log(JSON.stringify({ seedProgress: users.length, ...seeded }));
  }
  console.log(JSON.stringify({ seeded }));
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
    while (performance.now() < stop) {
      const iteration = sequence++;
      const user = users[(worker + Math.floor(iteration / traffic.length)) % users.length];
      const routeIndex = iteration % traffic.length;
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
    concurrency, seconds, writeTraffic, ...stats(timings),
    perSecond: rounded(timings.length * 1000 / (performance.now() - start)), errors, failures,
    routes: Object.fromEntries(Object.entries(byRoute).map(([route, values]) => [route, stats(values)]))
  };
}

async function main() {
  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.database, 'mysql', 'Load tests require an isolated MariaDB-backed instance');
  const users = await seedUsers(sustained ? 192 : 12);
  const plan = sustained
    ? [['warmup', 20, 30, false], ...Array.from({ length: 5 }, () => ['soak', 60, 60, true]),
      ['peak', 120, 60, true], ['recovery', 20, 45, true]]
    : [['read', 10, 10, false], ['mixed', 40, 30, true], ['mixed', 100, 30, true]];
  const phases = [];
  for (const [name, concurrency, seconds, writeTraffic] of plan) {
    const phase = { name, ...await runPhase(users, concurrency, seconds, writeTraffic) };
    phases.push(phase);
    console.log(JSON.stringify(phase));
  }
  const allWrites = new Set(users.flatMap(user => user.writes));
  assert(allWrites.size, 'Expected acknowledged application writes');
  assert.equal(allWrites.size, users.reduce((total, user) => total + user.writes.length, 0));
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
