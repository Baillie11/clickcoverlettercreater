"use strict";
const mysql = require("mysql2/promise");
function poolFromEnv() {
  return mysql.createPool({
    host: process.env.MYSQL_HOST || "localhost",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
    connectionLimit: 3,
    waitForConnections: true,
    queueLimit: 25,
    timezone: "Z",
    dateStrings: true,
  });
}
async function transaction(pool, fn) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (e) {
    await connection.rollback();
    throw e;
  } finally {
    connection.release();
  }
}
async function rows(db, sql, params = []) {
  return (await db.execute(sql, params))[0];
}
async function audit(db, actor, action, target = "") {
  await db.execute(
    "INSERT INTO vp_audit (actor,action,target,created_at) VALUES (?,?,?,UTC_TIMESTAMP())",
    [actor, action, target],
  );
}
module.exports = { poolFromEnv, transaction, rows, audit };
