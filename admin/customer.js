"use strict";
const { transaction, rows, audit } = require("./db");
const { wrap } = require("./security");
const { unsubscribe, bad } = require("./communications");
async function consent(db, userId, enabled, source) {
  if (typeof enabled !== "boolean") throw bad("Consent must be true or false");
  await db.execute(
    "INSERT INTO vp_customer_state (user_id,marketing_consent,consent_at,consent_source) VALUES (?,?,UTC_TIMESTAMP(),?) ON DUPLICATE KEY UPDATE marketing_consent=VALUES(marketing_consent),consent_at=UTC_TIMESTAMP(),consent_source=VALUES(consent_source)",
    [userId, enabled, source],
  );
  await audit(
    db,
    userId,
    enabled ? "marketing.opted_in" : "marketing.opted_out",
    userId,
  );
}
async function registration(pool, userId, body) {
  await transaction(pool, async (db) => {
    if (body.marketingConsent === true)
      await consent(db, userId, true, "registration-v1");
    const a = body.attribution;
    if (a?.consented === true) {
      const clean = (k) =>
        typeof a[k] === "string"
          ? a[k].replace(/[\x00-\x1f]/g, "").slice(0, 100)
          : null;
      let referrer = null;
      try {
        referrer = new URL(a.referrer).hostname.slice(0, 255);
      } catch {}
      await db.execute(
        "INSERT IGNORE INTO vp_attribution VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())",
        [
          userId,
          clean("source"),
          clean("medium"),
          clean("campaign"),
          clean("content"),
          clean("term"),
          referrer,
        ],
      );
    }
  });
}
function mount(app, getPool, getUser) {
  app.get("/email/unsubscribe/:token", (req, res) => {
    if (!/^[a-f0-9]{64}$/.test(req.params.token))
      return res.status(404).send("Invalid link");
    res
      .set("Referrer-Policy", "no-referrer")
      .set("Cache-Control", "no-store")
      .send(
        '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>VitaePro unsubscribe</title><h1>Unsubscribe from VitaePro</h1><p>Confirm to stop optional email communications.</p><form method="post"><button>Unsubscribe</button></form></html>',
      );
  });
  app.post(
    "/email/unsubscribe/:token",
    wrap(async (req, res) => {
      const pool = getPool();
      if (!pool) throw bad("Preferences temporarily unavailable", 503);
      await unsubscribe(pool, req.params.token);
      res.send("You have been unsubscribed.");
    }),
  );
  app.get(
    "/user/marketing-consent",
    wrap(async (req, res) => {
      const auth = await getUser(req);
      if (!auth) return res.status(401).json({ error: "Unauthorized" });
      const pool = getPool();
      if (!pool) throw bad("Preferences temporarily unavailable", 503);
      const [state] = await rows(
        pool,
        "SELECT marketing_consent,consent_at FROM vp_customer_state WHERE user_id=?",
        [auth.user.id],
      );
      res.json({
        consent: state?.marketing_consent === 1,
        updatedAt: state?.consent_at || null,
      });
    }),
  );
  app.post(
    "/user/marketing-consent",
    wrap(async (req, res) => {
      const auth = await getUser(req);
      if (!auth) return res.status(401).json({ error: "Unauthorized" });
      const pool = getPool();
      if (!pool) throw bad("Preferences temporarily unavailable", 503);
      await transaction(pool, (db) =>
        consent(db, auth.user.id, req.body.consent, "account-preferences-v1"),
      );
      res.json({ ok: true });
    }),
  );
}
module.exports = { mount, registration, consent };
