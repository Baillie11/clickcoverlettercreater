const { createHmac, randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { transaction, rows } = require('../admin/db');

function redactContacts(value) {
  return value.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email removed]')
    .replace(/(?:\+61[\s-]?|\(0[23478]\)[\s-]?|0[23478][\s-]?)(?:\d[\s-]?){7,9}\d/g, '[phone removed]');
}

async function importV1TestData(pool, aliasKey) {
  if (pool.pool?.config?.connectionConfig?.host !== '127.0.0.1' || !aliasKey || (await rows(pool, 'SELECT DATABASE() AS name'))[0]?.name !== 'vitaepro_test') {
    throw Error('V1 test import requires the isolated vitaepro_test database and an alias key.');
  }
  const digest = (type, value) => createHmac('sha256', aliasKey).update(type + ':' + value).digest('hex').slice(0, 32);
  const users = await rows(pool, 'SELECT id,createdAt FROM vitaepro_v1_source.users ORDER BY id');
  const responses = await rows(pool, 'SELECT id,userId,text,category,userCreated,source,tags,createdAt FROM vitaepro_v1_source.responses ORDER BY id');
  const owners = new Map(users.map(user => [user.id, digest('user', user.id)]));
  const included = responses.filter(response => owners.has(response.userId));
  const counts = new Map();
  for (const item of included) {
    if (item.userCreated && !['crowd','ai'].includes(item.category)) counts.set(item.userId, (counts.get(item.userId) || 0) + 1);
  }
  const candidate = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const password = candidate ? randomBytes(16).toString('base64url') : null;
  const passwordHash = password && await bcrypt.hash(password, 12);
  await transaction(pool, async db => {
    for (const user of users) {
      const alias = owners.get(user.id);
      const username = 'v1-' + alias.slice(0, 16) + '@example.invalid';
      await db.execute(`INSERT INTO users (id,username,passwordHash,createdAt,shareResponses) VALUES (?,?,?,?,0)
        ON DUPLICATE KEY UPDATE passwordHash=VALUES(passwordHash),shareResponses=0`,
      [alias, username, user.id === candidate ? passwordHash : '!disabled-v1-test-user', user.createdAt]);
    }
    for (const item of included) {
      await db.execute(`INSERT INTO responses (id,userId,text,category,userCreated,source,tags,createdAt)
        VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`,
      [digest('response', item.id), owners.get(item.userId), redactContacts(item.text), item.category,
        item.userCreated, item.source && redactContacts(item.source), item.tags && redactContacts(item.tags), item.createdAt]);
    }
  });
  return { users: users.length, responses: included.length, skippedUnowned: responses.length - included.length,
    signIn: candidate ? { username: 'v1-' + owners.get(candidate).slice(0, 16) + '@example.invalid', password } : null };
}

module.exports = { importV1TestData, redactContacts };
