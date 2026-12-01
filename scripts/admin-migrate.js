require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { poolFromEnv } = require("../admin/db");
async function migrate(pool) {
  const c = await pool.getConnection();
  try {
    const [[lock]] = await c.query(
      "SELECT GET_LOCK('vitaepro_admin_migrations',10) AS acquired",
    );
    if (!lock.acquired) throw new Error("Migration already running");
    await c.query(
      "CREATE TABLE IF NOT EXISTS vp_migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME NOT NULL) ENGINE=InnoDB",
    );
    for (const name of fs
      .readdirSync(path.join(__dirname, "../admin/migrations"))
      .filter((x) => x.endsWith(".sql"))
      .sort()) {
      const [existing] = await c.execute(
        "SELECT name FROM vp_migrations WHERE name=?",
        [name],
      );
      if (existing.length) continue;
      for (const sql of fs
        .readFileSync(path.join(__dirname, "../admin/migrations", name), "utf8")
        .split(";")
        .map((x) => x.trim())
        .filter(Boolean))
        await c.query(sql);
      await c.execute("INSERT INTO vp_migrations VALUES (?,UTC_TIMESTAMP())", [
        name,
      ]);
      console.log("Applied", name);
    }
    // Existing table names and columns verified in server.js. Never modify records.
    const [indexes] = await c.execute(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND INDEX_NAME='vp_users_created' LIMIT 1",
    );
    if (!indexes.length)
      await c.query("CREATE INDEX vp_users_created ON users(createdAt,id)");
    const [trackerIndexes] = await c.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='applications' AND INDEX_NAME='vp_applications_owner_date' LIMIT 1",
    );
    if (!trackerIndexes.length)
      await c.query("CREATE INDEX vp_applications_owner_date ON applications(userId,date)");
  } finally {
    await c.query("SELECT RELEASE_LOCK('vitaepro_admin_migrations')");
    c.release();
  }
}
if (require.main === module) {
  const pool = poolFromEnv();
  migrate(pool)
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
module.exports = { migrate };
