"use strict";
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { rows, audit, transaction } = require("./db");
const COOKIE = "vp_admin_session";
const hash = (value) =>
  crypto.createHash("sha256").update(String(value)).digest("hex");
const random = () => crypto.randomBytes(32).toString("hex");
function key() {
  const value = process.env.ADMIN_ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(value))
    throw new Error(
      "ADMIN_ENCRYPTION_KEY must be 32 random bytes encoded as hex",
    );
  return Buffer.from(value, "hex");
}
function encrypt(value) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  return [iv, cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]
    .map((x) => x.toString("hex"))
    .join(":");
}
function decrypt(value) {
  const [iv, body, final, tag] = value
    .split(":")
    .map((x) => Buffer.from(x, "hex"));
  const cipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([
    cipher.update(Buffer.concat([body, final])),
    cipher.final(),
  ]).toString("utf8");
}
function base32(buffer) {
  let bits = "";
  for (const byte of buffer) bits += byte.toString(2).padStart(8, "0");
  return bits
    .match(/.{1,5}/g)
    .map(
      (x) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(x.padEnd(5, "0"), 2)],
    )
    .join("");
}
function totp(secret, counter) {
  const bits = [...secret]
    .map((x) =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        .indexOf(x)
        .toString(2)
        .padStart(5, "0"),
    )
    .join("");
  const bytes = Buffer.from(
    (bits.match(/.{8}/g) || []).map((x) => parseInt(x, 2)),
  );
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", bytes).update(c).digest(),
    offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
function verifyTotp(secret, code, last = -1, time = Date.now()) {
  if (!/^\d{6}$/.test(String(code))) return null;
  const current = Math.floor(time / 30000);
  for (let c = current - 1; c <= current + 1; c++) {
    if (
      c > Number(last) &&
      crypto.timingSafeEqual(
        Buffer.from(totp(secret, c)),
        Buffer.from(String(code)),
      )
    )
      return c;
  }
  return null;
}
function token(req) {
  const matches = String(req.headers.cookie || "")
    .split(";")
    .map((x) => x.trim())
    .filter((x) => x.startsWith(COOKIE + "="));
  if (matches.length !== 1) return "";
  const value = matches[0].slice(COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(value) ? value : "";
}
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
function sameOrigin(req) {
  return (
    req.get("origin") ===
    new URL(process.env.APP_URL || "http://localhost:3050").origin
  );
}
function cookieOptions() {
  return {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === "production" ||
      (process.env.APP_URL || "").startsWith("https:"),
    sameSite: "strict",
    path: "/dashboard",
    maxAge: 4 * 3600000,
  };
}
function security(pool) {
  const requireAdmin = wrap(async (req, res, next) => {
    const t = token(req);
    if (!t)
      return res.status(401).json({ error: "Administrator sign-in required" });
    const [session] = await rows(
      pool,
      "SELECT s.*,a.email,a.role FROM vp_admin_sessions s JOIN vp_admins a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP() AND a.enabled=1",
      [hash(t)],
    );
    if (!session)
      return res.status(401).json({ error: "Administrator session expired" });
    req.admin = session;
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      (!sameOrigin(req) || req.get("x-csrf-token") !== session.csrf)
    )
      return res.status(403).json({ error: "Invalid CSRF token or origin" });
    next();
  });
  const permit =
    (...roles) =>
    (req, res, next) =>
      roles.includes(req.admin.role)
        ? next()
        : res.status(403).json({ error: "Permission denied" });
  const login = wrap(async (req, res) => {
    if (!sameOrigin(req))
      return res.status(403).json({ error: "Invalid origin" });
    const { email, password } = req.body || {};
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      email.length > 190 ||
      Buffer.byteLength(password) > 72
    )
      return res.status(400).json({ error: "Invalid credentials" });
    for (const value of [req.ip, email.toLowerCase()]) {
      const bucket = hash(value);
      await pool.execute(
        "INSERT INTO vp_login_limits (bucket,attempts,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE)) ON DUPLICATE KEY UPDATE attempts=IF(expires_at<UTC_TIMESTAMP(),1,attempts+1),expires_at=IF(expires_at<UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE),expires_at)",
        [bucket],
      );
      const [limit] = await rows(
        pool,
        "SELECT attempts FROM vp_login_limits WHERE bucket=?",
        [bucket],
      );
      if (limit.attempts > 10)
        return res
          .status(429)
          .json({ error: "Too many attempts. Try again in 15 minutes." });
    }
    const [admin] = await rows(
      pool,
      "SELECT * FROM vp_admins WHERE email=? AND enabled=1",
      [email.toLowerCase()],
    );
    const valid = await bcrypt.compare(
      password,
      admin?.password_hash ||
        "$2a$12$GLHBFfrBfe7MRgNbcEa.ju05MsQ1YuiHKTzd0i3uYtEZ0Xf57iyLi",
    );
    if (!admin || !valid) {
      await audit(pool, "anonymous", "admin.login.failed");
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const t = random(),
      csrf = random();
    const accepted = await transaction(pool, async (db) => {
      const [accounts] = await db.execute(
        "SELECT id FROM vp_admins WHERE id=? AND enabled=1 AND password_hash=? FOR UPDATE",
        [admin.id, admin.password_hash],
      );
      if (!accounts.length) return false;
      await db.execute(
        "INSERT INTO vp_admin_sessions (token_hash,admin_id,csrf,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 4 HOUR))",
        [hash(t), admin.id, csrf],
      );
      await audit(db, admin.id, "admin.login");
      return true;
    });
    if (!accepted)
      return res
        .status(401)
        .json({ error: "Invalid credentials" });
    res
      .cookie(COOKIE, t, cookieOptions())
      .json({ csrf, email: admin.email, role: admin.role });
  });
  const logout = wrap(async (req, res) => {
    await transaction(pool, async (db) => {
      await db.execute("DELETE FROM vp_admin_sessions WHERE token_hash=?", [
        req.admin.token_hash,
      ]);
      await audit(db, req.admin.admin_id, "admin.logout");
    });
    res
      .clearCookie(COOKIE, { ...cookieOptions(), maxAge: undefined })
      .json({ ok: true });
  });
  return { requireAdmin, permit, login, logout };
}
module.exports = {
  security,
  wrap,
  hash,
  random,
  encrypt,
  decrypt,
  base32,
  totp,
  verifyTotp,
  token,
  COOKIE,
};
