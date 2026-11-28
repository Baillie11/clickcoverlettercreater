require("dotenv").config();
const { poolFromEnv } = require("../admin/db");
const { runOne } = require("../admin/email-worker");
const pool = poolFromEnv();
runOne(pool)
  .then((result) => console.log(JSON.stringify(result)))
  .catch((e) => {
    console.error(e.code || "Email worker failed");
    process.exitCode = 1;
  })
  .finally(() => pool.end());
