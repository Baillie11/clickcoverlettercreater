const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const mysql = require('mysql2/promise');

async function migrate(pool) {
  const names = ['001-career-profile.sql', '002-career-documents.sql',
    '003-response-history.sql', '004-response-usage.sql', '005-community-examples.sql',
    '006-community-ratings.sql', '007-community-reports.sql',
    '008-job-vacancies.sql', '009-job-sources.sql', '010-job-preferences.sql',
    '011-preparation-packages.sql', '012-preparation-versions.sql',
    '013-preparation-question-kinds.sql', '014-preparation-review.sql', '015-manual-submissions.sql',
    '016-simulation-settings.sql', '017-simulated-submissions.sql',
    '018-organisations.sql', '019-agency-units.sql', '020-agency-members.sql',
    '021-agency-invites.sql', '022-agency-assignments.sql', '023-agency-events.sql',
    '024-agency-plans.sql', '025-agency-plan-defaults.sql', '026-agency-licences.sql', '027-agency-billing-test.sql',
    '028-agency-feedback-test.sql', '029-operations-daily.sql'];
  const conn = await pool.getConnection();
  let acquired = false;
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('vitaepro_career_migrations', 10) AS acquired");
    acquired = lock.acquired === 1;
    if (!acquired) throw new Error('Career migration lock unavailable');
    await conn.query(`CREATE TABLE IF NOT EXISTS vp_career_migrations (
      name VARCHAR(100) PRIMARY KEY, checksum CHAR(64) NOT NULL,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB`);
    for (const name of names) {
      const sql = await readFile(join(__dirname, '../career/migrations', name), 'utf8');
      const checksum = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
      const [[existing]] = await conn.execute('SELECT checksum FROM vp_career_migrations WHERE name = ?', [name]);
      if (existing) {
        if (existing.checksum !== checksum) throw new Error('Career migration checksum mismatch for ' + name);
        continue;
      }
      await conn.query(sql);
      await conn.execute('INSERT INTO vp_career_migrations (name, checksum) VALUES (?, ?)', [name, checksum]);
    }
  } finally {
    try {
      if (acquired) await conn.query("SELECT RELEASE_LOCK('vitaepro_career_migrations')");
    } finally {
      conn.release();
    }
  }
}

if (require.main === module) {
  const [database, port] = process.argv.slice(2);
  if (process.argv.length !== 4 || !/^vitaepro_(?:restore|test)(?:_[a-z0-9]+)?$/.test(database || '') ||
      !/^\d{1,5}$/.test(port || '') || Number(port) < 1024 || Number(port) > 65535 ||
      !process.env.VP_LOCAL_DB_USER || !process.env.VP_LOCAL_DB_PASSWORD) {
    console.error('Usage: node scripts/career-migrate.js vitaepro_test <local-port> with VP_LOCAL_DB_USER and VP_LOCAL_DB_PASSWORD');
    process.exitCode = 1;
  } else {
    const pool = mysql.createPool({
      host: '127.0.0.1', port: Number(port), database,
      user: process.env.VP_LOCAL_DB_USER, password: process.env.VP_LOCAL_DB_PASSWORD
    });
    migrate(pool).then(() => console.log('Career schema ready')).catch(error => {
      console.error(error.code || error.message);
      process.exitCode = 1;
    }).finally(() => pool.end());
  }
}

module.exports = { migrate };
