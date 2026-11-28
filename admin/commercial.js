"use strict";
const crypto = require("crypto");
const { rows, transaction, audit } = require("./db");
const { wrap } = require("./security");
const {
  preview,
  message,
  draftCampaign,
  queueCampaign,
  bad,
} = require("./communications");
function mount(router, pool, auth) {
  const manage = auth.permit("super", "administrator"),
    superOnly = auth.permit("super");
  router.get(
    "/api/subscriptions",
    wrap(async (req, res) =>
      res.json({
        billingActive: false,
        featureFlag: process.env.SUBSCRIPTIONS_ENABLED === "true",
        plans: await rows(
          pool,
          "SELECT * FROM vp_plans ORDER BY price_cents,name",
        ),
        distribution: await rows(
          pool,
          "SELECT COALESCE(s.plan_id,'free') AS plan,COALESCE(s.status,'free') AS status,COUNT(*) AS count FROM users u LEFT JOIN vp_subscriptions s ON s.user_id=u.id GROUP BY plan,status",
        ),
      }),
    ),
  );
  router.post(
    "/api/plans",
    superOnly,
    wrap(async (req, res) => {
      const p = req.body;
      if (
        typeof p.name !== "string" ||
        !p.name.trim() ||
        p.name.length > 100 ||
        !Number.isInteger(p.priceCents) ||
        p.priceCents < 0 ||
        p.priceCents > 1000000 ||
        !["month", "year"].includes(p.interval) ||
        !p.entitlements ||
        typeof p.entitlements !== "object" ||
        Array.isArray(p.entitlements) ||
        JSON.stringify(p.entitlements).length > 10000
      )
        throw bad("Invalid plan");
      const id = p.id || crypto.randomUUID();
      if (typeof id !== "string" || id.length > 36)
        throw bad("Invalid plan ID");
      await transaction(pool, async (db) => {
        if (p.id) {
          const [r] = await db.execute(
            "UPDATE vp_plans SET name=?,price_cents=?,billing_interval=?,entitlements=? WHERE id=?",
            [
              p.name,
              p.priceCents,
              p.interval,
              JSON.stringify(p.entitlements),
              id,
            ],
          );
          if (!r.affectedRows) throw bad("Plan not found", 404);
        } else
          await db.execute(
            "INSERT INTO vp_plans (id,name,price_cents,billing_interval,entitlements,created_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())",
            [
              id,
              p.name,
              p.priceCents,
              p.interval,
              JSON.stringify(p.entitlements),
            ],
          );
        await audit(db, req.admin.admin_id, "plan.draft.saved", id);
      });
      res.json({ id });
    }),
  );
  router.post(
    "/api/users/:id/subscription",
    superOnly,
    wrap(async (req, res) => {
      const p = req.body;
      if (!["free", "trial", "cancelled"].includes(p.status))
        throw bad("Paid subscription activation is not implemented");
      for (const k of ["trialEnds", "renewsAt"])
        if (p[k] && !/^\d{4}-\d{2}-\d{2}$/.test(p[k]))
          throw bad("Invalid date");
      await transaction(pool, async (db) => {
        if (
          !(await rows(db, "SELECT id FROM users WHERE id=?", [req.params.id]))
            .length ||
          !(await rows(db, "SELECT id FROM vp_plans WHERE id=?", [p.planId]))
            .length
        )
          throw bad("User or plan not found", 404);
        await db.execute(
          "INSERT INTO vp_subscriptions (user_id,plan_id,status,trial_ends,renews_at,updated_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE plan_id=VALUES(plan_id),status=VALUES(status),trial_ends=VALUES(trial_ends),renews_at=VALUES(renews_at),updated_at=UTC_TIMESTAMP()",
          [
            req.params.id,
            p.planId,
            p.status,
            p.trialEnds || null,
            p.renewsAt || null,
          ],
        );
        await audit(
          db,
          req.admin.admin_id,
          "subscription.assignment",
          req.params.id,
        );
      });
      res.json({ ok: true, enforcement: false });
    }),
  );
  router.get(
    "/api/communications",
    manage,
    wrap(async (req, res) =>
      res.json({
        templates: await rows(
          pool,
          "SELECT * FROM vp_email_templates ORDER BY created_at DESC LIMIT 100",
        ),
        campaigns: await rows(
          pool,
          "SELECT id,subject,kind,recipient_count,status,created_at FROM vp_campaigns ORDER BY created_at DESC LIMIT 100",
        ),
        delivery: await rows(
          pool,
          "SELECT status,COUNT(*) AS count FROM vp_email_jobs GROUP BY status",
        ),
        dispatchEnabled: process.env.EMAIL_DISPATCH_ENABLED === "true",
        bulkEnabled: process.env.BULK_EMAIL_ENABLED === "true",
      }),
    ),
  );
  router.get(
    "/api/users/:id/emails",
    manage,
    wrap(async (req, res) =>
      res.json(
        await rows(
          pool,
          "SELECT c.subject,c.kind,j.status,j.sent_at,j.error_code FROM vp_email_jobs j JOIN vp_campaigns c ON c.id=j.campaign_id WHERE j.user_id=? ORDER BY j.id DESC LIMIT 100",
          [req.params.id],
        ),
      ),
    ),
  );
  router.post(
    "/api/communications/preview",
    manage,
    wrap(async (req, res) => res.json(await preview(pool, req.body))),
  );
  router.post(
    "/api/communications/templates",
    manage,
    wrap(async (req, res) => {
      message(req.body);
      if (
        typeof req.body.name !== "string" ||
        !req.body.name.trim() ||
        req.body.name.length > 100
      )
        throw bad("Template name required");
      const id = crypto.randomUUID();
      await transaction(pool, async (db) => {
        await db.execute(
          "INSERT INTO vp_email_templates VALUES (?,?,?,?,UTC_TIMESTAMP())",
          [id, req.body.name, req.body.subject, req.body.body],
        );
        await audit(db, req.admin.admin_id, "email.template.created", id);
      });
      res.json({ id });
    }),
  );
  router.post(
    "/api/communications/drafts",
    manage,
    wrap(async (req, res) =>
      res.json(await draftCampaign(pool, req.admin.admin_id, req.body)),
    ),
  );
  router.post(
    "/api/communications/:id/queue",
    manage,
    wrap(async (req, res) =>
      res.json(
        await queueCampaign(
          pool,
          req.admin.admin_id,
          req.params.id,
          req.body.confirmation,
        ),
      ),
    ),
  );
  router.post(
    "/api/communications/suppress",
    manage,
    wrap(async (req, res) => {
      if (
        typeof req.body.email !== "string" ||
        req.body.email.length > 190 ||
        !req.body.email.includes("@")
      )
        throw bad("Valid email required");
      await transaction(pool, async (db) => {
        await db.execute(
          "INSERT INTO vp_suppressions VALUES (?,'administrator',UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE reason='administrator'",
          [req.body.email.toLowerCase()],
        );
        await audit(
          db,
          req.admin.admin_id,
          "email.suppressed",
          req.body.email.toLowerCase(),
        );
      });
      res.json({ ok: true });
    }),
  );
  router.post(
    "/api/communications/test",
    manage,
    wrap(async (req, res) => {
      message(req.body);
      if (
        process.env.EMAIL_TEST_ENABLED !== "true" ||
        !process.env.EMAIL_TEST_RECIPIENT ||
        !process.env.EMAIL_FROM
      )
        throw bad(
          "Test email requires EMAIL_TEST_ENABLED and a fixed EMAIL_TEST_RECIPIENT",
          409,
        );
      const [recent] = await rows(
        pool,
        "SELECT id FROM vp_audit WHERE actor=? AND action='email.test' AND created_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 MINUTE) LIMIT 1",
        [req.admin.admin_id],
      );
      if (recent) throw bad("Wait one minute between test sends", 429);
      await audit(pool, req.admin.admin_id, "email.test");
      await require("./email-worker")
        .provider()
        .send({
          from: process.env.EMAIL_FROM,
          to: process.env.EMAIL_TEST_RECIPIENT,
          subject: "[TEST] " + req.body.subject,
          text: req.body.body,
        });
      res.json({ ok: true });
    }),
  );
  router.get(
    "/api/marketing",
    wrap(async (req, res) =>
      res.json({
        visitors: null,
        costPerRegistration: null,
        customerAcquisitionCost: null,
        funnel: (
          await rows(
            pool,
            `SELECT (SELECT COUNT(*) FROM users) AS registered,
      (SELECT COUNT(DISTINCT user_id) FROM vp_events WHERE kind IN ('cover_letter','response')) AS firstDocument,
      (SELECT COUNT(DISTINCT user_id) FROM vp_events WHERE kind='submission') AS submitted,
      (SELECT COUNT(*) FROM (SELECT user_id FROM vp_events GROUP BY user_id HAVING COUNT(DISTINCT DATE(DATE_ADD(created_at,INTERVAL 10 HOUR)))>1) r) AS returningUsers,
      (SELECT COUNT(*) FROM vp_subscriptions WHERE status='trial') AS trial`,
          )
        )[0],
        attribution: await rows(
          pool,
          "SELECT source,medium,campaign,COUNT(*) AS registrations FROM vp_attribution GROUP BY source,medium,campaign ORDER BY registrations DESC LIMIT 100",
        ),
      }),
    ),
  );
  require("./clicksurvey").mount(router, pool, auth);
}
module.exports = { mount };
