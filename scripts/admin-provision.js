require("dotenv").config();
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { poolFromEnv, transaction, audit } = require("../admin/db");
const { encrypt, base32 } = require("../admin/security");
async function main() {
  const email = process.env.ADMIN_EMAIL,
    password = process.env.ADMIN_PASSWORD;
  if (
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !password ||
    password.length < 16 ||
    Buffer.byteLength(password) > 72
  )
    throw new Error(
      "Set ADMIN_EMAIL and ADMIN_PASSWORD (16–72 bytes) through a secure environment, not command-line arguments.",
    );
  const secret = base32(crypto.randomBytes(20));
  const pool = poolFromEnv();
  try {
    await transaction(pool, async (db) => {
      const id = crypto.randomUUID();
      await db.execute(
        "INSERT INTO vp_admins (id,email,password_hash,role,mfa_secret,last_counter,created_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP())",
        [
          id,
          email.toLowerCase(),
          await bcrypt.hash(password, 12),
          process.env.ADMIN_ROLE || "super",
          encrypt(secret),
          -1,
        ],
      );
      await audit(db, "local-cli", "admin.provisioned", id);
    });
    console.log(
      "Administrator provisioned with password sign-in. Clear ADMIN_PASSWORD from the environment.",
    );
  } finally {
    await pool.end();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
