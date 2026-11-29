"use strict";
const express = require("express");
const path = require("path");
const { security, wrap } = require("./security");
const { rows, transaction, audit } = require("./db");
const { analytics, users } = require("./analytics");
function createRouter(pool) {
  const router = express.Router(),
    auth = security(pool);
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.set("X-Frame-Options", "DENY");
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    next();
  });
  router.use(
    "/assets",
    express.static(path.join(__dirname, "public"), { index: false }),
  );
  router.post("/api/login", auth.login);
  const recovery = require("./password-reset").passwordReset(pool);
  router.post("/api/forgot-password", recovery.forgot);
  router.post("/api/reset-password", recovery.reset);
  router.get(["/forgot-password", "/reset-password"], (req,res) => res.sendFile(path.join(__dirname,"public/password-reset.html")));
  router.use("/api", auth.requireAdmin);
  require("./operations").mountOperations(router, pool, auth);
  require("./agency-feedback").mountAgencyFeedback(router, pool, auth);
  router.get("/operations", (req, res, next) => {
    if (!require("./security").token(req)) return res.redirect("/dashboard/login");
    auth.requireAdmin(req, res, () => auth.permit("super", "administrator", "analyst")(req, res, next));
  }, (_req, res) => res.sendFile(path.join(__dirname, "public/operations.html")));
  require("../agency/index").mountPlatformAgencies(router, pool, auth);
  router.get("/agencies", (req, res, next) => {
    if (!require("./security").token(req)) return res.redirect("/dashboard/login");
    auth.requireAdmin(req, res, () => auth.permit("super")(req, res, next));
  }, (_req, res) => res.sendFile(path.join(__dirname, "public/agencies.html")));
  require("../library/community").mountModeration(router, pool, auth);
  router.get("/community", (req, res, next) => {
    if (!require("./security").token(req)) return res.redirect("/dashboard/login");
    auth.requireAdmin(req, res, () => auth.permit("super", "administrator")(req, res, next));
  }, (_req, res) => res.sendFile(path.join(__dirname, "public/community.html")));
  router.get("/api/session", (req, res) =>
    res.json({
      email: req.admin.email,
      role: req.admin.role,
      csrf: req.admin.csrf,
    }),
  );
  router.post("/api/logout", auth.logout);
  router.get(
    "/api/analytics",
    wrap(async (req, res) => res.json(await analytics(pool, req.query))),
  );
  router.get(
    "/api/users",
    auth.permit("super", "administrator"),
    wrap(async (req, res) => res.json(await users(pool, req.query))),
  );
  router.get(
    "/api/users/:id",
    auth.permit("super", "administrator"),
    wrap(async (req, res) => {
      const [user] = await rows(
        pool,
        "SELECT u.id,u.username AS email,u.createdAt,COALESCE(s.status,'active') AS status,COALESCE(s.marketing_consent,0) AS marketingConsent FROM users u LEFT JOIN vp_customer_state s ON s.user_id=u.id WHERE u.id=?",
        [req.params.id],
      );
      if (!user) return res.status(404).json({ error: "User not found" });
      user.activity = await rows(
        pool,
        "SELECT kind,quantity,created_at FROM vp_events WHERE user_id=? ORDER BY created_at DESC LIMIT 100",
        [user.id],
      );
      user.counts = await rows(
        pool,
        "SELECT kind,SUM(quantity) AS count FROM vp_events WHERE user_id=? GROUP BY kind",
        [user.id],
      );
      user.subscription = (
        await rows(
          pool,
          "SELECT s.plan_id,p.name,s.status,s.trial_ends,s.renews_at FROM vp_subscriptions s JOIN vp_plans p ON p.id=s.plan_id WHERE s.user_id=?",
          [user.id],
        )
      )[0] || { name: "Free", status: "free" };
      user.emails = await rows(
        pool,
        "SELECT c.subject,j.status,j.sent_at FROM vp_email_jobs j JOIN vp_campaigns c ON c.id=j.campaign_id WHERE j.user_id=? ORDER BY j.id DESC LIMIT 100",
        [user.id],
      );
      res.json(user);
    }),
  );
  router.post(
    "/api/users/:id/status",
    auth.permit("super", "administrator"),
    wrap(async (req, res) => {
      if (!["active", "suspended"].includes(req.body.status))
        return res.status(400).json({ error: "Invalid account status" });
      await transaction(pool, async (db) => {
        const [user] = await rows(
          db,
          "SELECT id FROM users WHERE id=? FOR UPDATE",
          [req.params.id],
        );
        if (!user)
          throw Object.assign(new Error("User not found"), { status: 404 });
        await db.execute(
          "INSERT INTO vp_customer_state (user_id,status) VALUES (?,?) ON DUPLICATE KEY UPDATE status=VALUES(status)",
          [user.id, req.body.status],
        );
        if (req.body.status === "suspended")
          await db.execute("DELETE FROM sessions WHERE userId=?", [user.id]);
        await audit(
          db,
          req.admin.admin_id,
          "customer." + req.body.status,
          user.id,
        );
      });
      res.json({ ok: true });
    }),
  );
  router.get(
    "/api/settings",
    auth.permit("super"),
    wrap(async (req, res) =>
      res.json({
        administrators: await rows(
          pool,
          "SELECT id,email,role,enabled,created_at FROM vp_admins ORDER BY created_at",
        ),
        audit: await rows(
          pool,
          "SELECT actor,action,target,created_at FROM vp_audit ORDER BY id DESC LIMIT 100",
        ),
        subscriptionsEnabled: process.env.SUBSCRIPTIONS_ENABLED === "true",
        bulkEmailEnabled: process.env.BULK_EMAIL_ENABLED === "true",
      }),
    ),
  );
  router.post(
    "/api/administrators/:id",
    auth.permit("super"),
    wrap(async (req, res) => {
      if (req.params.id === req.admin.admin_id)
        return res
          .status(400)
          .json({ error: "Cannot change your own administrator access" });
      if (
        !["super", "administrator", "analyst"].includes(req.body.role) ||
        typeof req.body.enabled !== "boolean"
      )
        return res.status(400).json({ error: "Invalid role or enabled value" });
      await transaction(pool, async (db) => {
        const [r] = await db.execute(
          "UPDATE vp_admins SET role=?,enabled=? WHERE id=?",
          [req.body.role, req.body.enabled, req.params.id],
        );
        if (!r.affectedRows)
          throw Object.assign(new Error("Administrator not found"), {
            status: 404,
          });
        await db.execute("DELETE FROM vp_admin_sessions WHERE admin_id=?", [
          req.params.id,
        ]);
        await audit(
          db,
          req.admin.admin_id,
          "admin.access.changed",
          req.params.id,
        );
      });
      res.json({ ok: true });
    }),
  );
  // Additional commercial routes are attached before the API 404 below.
  require("./commercial").mount(router, pool, auth);
  router.use("/api", (req, res) =>
    res.status(404).json({ error: "Unknown administration endpoint" }),
  );
  router.get("/login", (req, res) =>
    res.sendFile(path.join(__dirname, "public/index.html")),
  );
  router.get(
    [
      "/",
      "/users",
      "/users/:id",
      "/analytics",
      "/cover-letters",
      "/responses",
      "/applications",
      "/subscriptions",
      "/communications",
      "/clicksurvey",
      "/marketing",
      "/settings",
    ],
    (req, res, next) => {
      // Do not expose a protected page before validating the independent admin cookie.
      if (!require("./security").token(req))
        return res.redirect("/dashboard/login");
      auth.requireAdmin(req, res, () =>
        res.sendFile(path.join(__dirname, "public/index.html")),
      );
    },
  );
  router.use((err, req, res, next) => {
    console.error(
      "Administration request failed:",
      err.code || err.status || "internal",
    );
    res
      .status(err.status || 500)
      .json({
        error: err.status ? err.message : "Administration service unavailable",
      });
  });
  return router;
}
module.exports = { createRouter };
