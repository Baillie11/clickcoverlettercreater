"use strict";
const nodemailer = require("nodemailer");
const { rows, transaction } = require("./db");
const { dispatchReady } = require("./communications");
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function provider() {
  if (
    !process.env.EMAIL_HOST ||
    !process.env.EMAIL_USER ||
    !process.env.EMAIL_PASSWORD
  )
    throw new Error("SMTP provider not configured");
  const transport = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT || 587),
    secure: process.env.EMAIL_PORT === "465",
    requireTLS: process.env.EMAIL_PORT !== "465",
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD },
    connectionTimeout: 15000,
    socketTimeout: 30000,
  });
  return { send: (mail) => transport.sendMail(mail) };
}
function formatted(job) {
  const unsubscribe = new URL(
    "/email/unsubscribe/" + job.unsubscribe_token,
    process.env.APP_URL,
  ).href;
  const footer = `VitaePro\n${process.env.EMAIL_BUSINESS_ADDRESS}\nUnsubscribe: ${unsubscribe}`;
  return {
    from: process.env.EMAIL_FROM,
    to: { address: job.email },
    subject: job.subject,
    text: job.body + "\n\n" + footer,
    html:
      '<div style="font-family:Arial,sans-serif;max-width:640px"><h2>VitaePro</h2><div style="white-space:pre-wrap">' +
      escape(job.body) +
      "</div><hr><p>" +
      escape(process.env.EMAIL_BUSINESS_ADDRESS) +
      '</p><a href="' +
      escape(unsubscribe) +
      '">Unsubscribe</a></div>',
    messageId: `<vp-${job.id}@${new URL(process.env.APP_URL).hostname}>`,
    headers: { "List-Unsubscribe": `<${unsubscribe}>` },
  };
}
async function runOne(pool, mailProvider) {
  if (!dispatchReady(1)) return { disabled: true };
  const c = await pool.getConnection();
  try {
    // One dispatcher at a time across processes; global rate limit survives restarts.
    const [[lock]] = await c.query(
      "SELECT GET_LOCK('vp_email_dispatch',0) AS ok",
    );
    if (!lock.ok) return { busy: true };
    const [recent] = await rows(
      c,
      "SELECT attempted_at FROM vp_email_jobs WHERE attempted_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 SECOND) LIMIT 1",
    );
    if (recent) return { throttled: true };
    await c.execute(
      "UPDATE vp_email_jobs SET status='unknown',error_code='worker_interrupted' WHERE status='sending' AND attempted_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 MINUTE)",
    );
    const job = await transaction(pool, async (db) => {
      const [j] = await rows(
        db,
        "SELECT j.*,c.subject,c.body,c.kind,c.recipient_count FROM vp_email_jobs j JOIN vp_campaigns c ON c.id=j.campaign_id WHERE j.status='queued' AND c.status='queued' ORDER BY j.id LIMIT 1 FOR UPDATE",
      );
      if (!j) return null;
      if (!dispatchReady(j.recipient_count)) return null;
      const [eligible] = await rows(
        db,
        "SELECT u.id FROM users u LEFT JOIN vp_customer_state s ON s.user_id=u.id WHERE u.id=? AND u.username=? AND COALESCE(s.status,'active')='active' AND NOT EXISTS(SELECT 1 FROM vp_suppressions WHERE email=u.username) AND (?='service' OR s.marketing_consent=1)",
        [j.user_id, j.email, j.kind],
      );
      if (!eligible) {
        await db.execute(
          "UPDATE vp_email_jobs SET status='suppressed' WHERE id=?",
          [j.id],
        );
        return null;
      }
      await db.execute(
        "UPDATE vp_email_jobs SET status='sending',attempted_at=UTC_TIMESTAMP() WHERE id=?",
        [j.id],
      );
      return j;
    });
    if (!job) return { idle: true };
    try {
      const result = await (mailProvider || provider()).send(formatted(job));
      if (result.rejected?.length)
        throw Object.assign(new Error("Rejected"), {
          code: "recipient_rejected",
        });
      await c.execute(
        "UPDATE vp_email_jobs SET status='sent',sent_at=UTC_TIMESTAMP(),provider_id=? WHERE id=?",
        [String(result.messageId || "accepted").slice(0, 255), job.id],
      );
      return { sent: true };
    } catch (e) {
      // SMTP timeouts may occur after acceptance. Never automatically retry uncertain delivery.
      await c.execute(
        "UPDATE vp_email_jobs SET status='unknown',error_code=? WHERE id=?",
        [String(e.code || "provider_error").slice(0, 100), job.id],
      );
      return { unknown: true };
    }
  } finally {
    await c.query("SELECT RELEASE_LOCK('vp_email_dispatch')");
    c.release();
  }
}
module.exports = { runOne, provider, formatted };
