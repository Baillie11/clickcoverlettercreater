"use strict";
const crypto = require("crypto");
const { rows, transaction, audit } = require("./db");
const { customerFilter } = require("./analytics");
const { hash } = require("./security");
function bad(message, status = 400) {
  return Object.assign(new Error(message), { status });
}
function audience(input = {}) {
  const kind = input.kind;
  if (!["service", "marketing"].includes(kind))
    throw bad("Choose service or marketing communication");
  const filters = input.filters || {},
    f = customerFilter(filters);
  let where =
    f.where +
    " AND COALESCE(s.status,'active')='active' AND u.username REGEXP '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}$' AND NOT EXISTS(SELECT 1 FROM vp_suppressions sup WHERE sup.email=u.username)";
  if (kind === "marketing") where += " AND s.marketing_consent=1";
  const ids = Array.isArray(input.userIds) ? [...new Set(input.userIds)] : [];
  if (
    ids.length > 100 ||
    ids.some((x) => typeof x !== "string" || x.length > 50)
  )
    throw bad("Select up to 100 users");
  if (ids.length) {
    where += ` AND u.id IN (${ids.map(() => "?").join(",")})`;
    f.params.push(...ids);
  }
  // Service communications cannot be used as an unconsented bulk campaign channel.
  if (kind === "service" && ids.length !== 1)
    throw bad("Service messages require one explicitly selected user");
  if (filters.plan) {
    where +=
      " AND COALESCE((SELECT plan_id FROM vp_subscriptions sub WHERE sub.user_id=u.id),'free')=?";
    f.params.push(String(filters.plan).slice(0, 36));
  }
  if (filters.subscriptionStatus) {
    if (
      !["free", "trial", "active", "cancelled"].includes(
        filters.subscriptionStatus,
      )
    )
      throw bad("Invalid subscription status");
    where +=
      " AND COALESCE((SELECT status FROM vp_subscriptions sub WHERE sub.user_id=u.id),'free')=?";
    f.params.push(filters.subscriptionStatus);
  }
  if (filters.activity === "first")
    where +=
      " AND (SELECT COUNT(*) FROM vp_events e WHERE e.user_id=u.id AND e.kind IN ('cover_letter','response'))=1";
  if (filters.activity === "high")
    where +=
      " AND (SELECT COUNT(*) FROM vp_events e WHERE e.user_id=u.id AND e.kind IN ('cover_letter','response') AND e.created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY))>=10";
  return {
    sql:
      "FROM users u LEFT JOIN vp_customer_state s ON s.user_id=u.id WHERE " +
      where,
    params: f.params,
  };
}
async function preview(db, input) {
  const a = audience(input);
  const [r] = await rows(db, "SELECT COUNT(*) AS count " + a.sql, a.params);
  const count = Number(r.count);
  return {
    count,
    previewHash: hash(JSON.stringify(input) + ":" + count),
    kind: input.kind,
  };
}
function message(body) {
  if (
    typeof body.subject !== "string" ||
    !body.subject.trim() ||
    body.subject.length > 200 ||
    /[\r\n]/.test(body.subject) ||
    typeof body.body !== "string" ||
    !body.body.trim() ||
    body.body.length > 20000
  )
    throw bad(
      "Subject and body required (200 / 20,000 characters maximum; subject must be one line)",
    );
  return body;
}
async function draftCampaign(pool, actor, input) {
  message(input);
  const target = input.audience;
  if (!/^[a-f0-9-]{36}$/.test(input.requestId || ""))
    throw bad("A unique draft request ID is required");
  return transaction(pool, async (db) => {
    const [saved] = await rows(
      db,
      "SELECT * FROM vp_campaigns WHERE id=? FOR UPDATE",
      [input.requestId],
    );
    if (saved) {
      if (
        saved.actor !== actor ||
        saved.subject !== input.subject ||
        saved.body !== input.body ||
        saved.audience !== JSON.stringify(target)
      )
        throw bad("Draft request ID already used for different content", 409);
      return { id: saved.id, count: saved.recipient_count };
    }
    const p = await preview(db, target);
    if (input.previewHash !== p.previewHash)
      throw bad("Audience changed; preview recipients again", 409);
    if (!p.count || p.count > 10000)
      throw bad("Campaign must have 1–10,000 eligible recipients");
    const id = input.requestId,
      a = audience(target);
    await db.execute(
      "INSERT INTO vp_campaigns (id,actor,subject,body,kind,audience,recipient_count,created_at) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())",
      [
        id,
        actor,
        input.subject,
        input.body,
        target.kind,
        JSON.stringify(target),
        p.count,
      ],
    );
    // Snapshot in SQL; unique campaign/user key prevents duplicate jobs. No recipient table loaded into memory.
    await db.execute(
      `INSERT INTO vp_email_jobs (campaign_id,user_id,email,unsubscribe_token) SELECT ?,u.id,u.username,LOWER(HEX(RANDOM_BYTES(32))) ${a.sql}`,
      [id, ...a.params],
    );
    await audit(db, actor, "email.draft", id);
    return { id, count: p.count };
  });
}
function dispatchReady(count) {
  return (
    process.env.EMAIL_DISPATCH_ENABLED === "true" &&
    process.env.EMAIL_SENDER_VERIFIED === "true" &&
    process.env.EMAIL_UNSUBSCRIBE_TESTED === "true" &&
    !!process.env.EMAIL_FROM &&
    !!process.env.EMAIL_BUSINESS_ADDRESS &&
    (count === 1 || process.env.BULK_EMAIL_ENABLED === "true")
  );
}
async function queueCampaign(pool, actor, id, confirmation) {
  return transaction(pool, async (db) => {
    const [campaign] = await rows(
      db,
      "SELECT * FROM vp_campaigns WHERE id=? FOR UPDATE",
      [id],
    );
    if (!campaign) throw bad("Campaign not found", 404);
    if (campaign.status !== "draft")
      throw bad("Campaign already queued or cancelled", 409);
    if (confirmation !== `SEND ${campaign.recipient_count}`)
      throw bad("Confirm the exact recipient count with SEND <count>");
    if (!dispatchReady(campaign.recipient_count))
      throw bad(
        "Email dispatch is disabled until sender and unsubscribe checks pass",
        409,
      );
    await db.execute("UPDATE vp_campaigns SET status='queued' WHERE id=?", [
      id,
    ]);
    await db.execute(
      "UPDATE vp_email_jobs SET status='queued' WHERE campaign_id=? AND status='draft'",
      [id],
    );
    await audit(db, actor, "email.queued", id);
    return { ok: true };
  });
}
async function unsubscribe(pool, token) {
  if (!/^[a-f0-9]{64}$/.test(token || ""))
    throw bad("Invalid unsubscribe link", 404);
  await transaction(pool, async (db) => {
    const [job] = await rows(
      db,
      "SELECT user_id,email FROM vp_email_jobs WHERE unsubscribe_token=?",
      [token],
    );
    if (!job) throw bad("Invalid unsubscribe link", 404);
    await db.execute(
      "INSERT INTO vp_suppressions (email,reason,created_at) VALUES (?,'unsubscribe',UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE reason='unsubscribe'",
      [job.email],
    );
    await db.execute(
      "INSERT INTO vp_customer_state (user_id,marketing_consent,consent_at,consent_source) VALUES (?,0,UTC_TIMESTAMP(),'unsubscribe') ON DUPLICATE KEY UPDATE marketing_consent=0,consent_at=UTC_TIMESTAMP(),consent_source='unsubscribe'",
      [job.user_id],
    );
    await audit(db, "recipient", "marketing.unsubscribed", job.user_id);
  });
}
module.exports = {
  bad,
  audience,
  preview,
  message,
  draftCampaign,
  queueCampaign,
  dispatchReady,
  unsubscribe,
};
