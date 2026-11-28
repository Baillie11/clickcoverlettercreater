"use strict";
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");
const { hash, random, wrap } = require("./security");
const { rows, transaction, audit } = require("./db");
function mailTransport() {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) throw new Error("Reset email unavailable");
  return nodemailer.createTransport({
    ...(process.env.EMAIL_HOST ? {host:process.env.EMAIL_HOST,port:Number(process.env.EMAIL_PORT || 587),secure:process.env.EMAIL_PORT === "465",requireTLS:process.env.EMAIL_PORT !== "465"} : {service: process.env.EMAIL_SERVICE || "gmail"}),
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD },
    connectionTimeout: 10000, socketTimeout: 15000,
  });
}
async function verifyMail() {
  const transport = mailTransport();
  try { await transport.verify(); } finally { transport.close(); }
}
async function sendReset(to, link) {
  const transport = mailTransport();
  try { await transport.sendMail({from: process.env.EMAIL_FROM || process.env.EMAIL_USER, to: {address:to},
    subject: "Reset your VitaePro administrator password",
    text: `Use this link to reset your administrator password:\n\n${link}\n\nThis link expires in 30 minutes and works once. If you did not request it, you can ignore this email.`,
  }); } finally { transport.close(); }
}
function passwordReset(pool, send = sendReset, verify = send === sendReset ? verifyMail : async () => {}) {
  async function guard(req, scope) {
    if (req.get("origin") !== new URL(process.env.APP_URL || "http://localhost:3050").origin)
      throw Object.assign(new Error("Invalid origin"), {status:403});
    for (const value of [req.ip, scope]) {
      const bucket = hash("reset:" + value);
      await pool.execute("INSERT INTO vp_login_limits (bucket,attempts,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE)) ON DUPLICATE KEY UPDATE attempts=IF(expires_at<UTC_TIMESTAMP(),1,attempts+1),expires_at=IF(expires_at<UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE),expires_at)", [bucket]);
      const [limit] = await rows(pool,"SELECT attempts FROM vp_login_limits WHERE bucket=?",[bucket]);
      if(limit.attempts > 5) throw Object.assign(new Error("Too many attempts. Try again in 15 minutes."),{status:429});
    }
  }
  return {
    forgot: wrap(async (req,res) => {
      const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
      if(!email || email.length>190) return res.status(400).json({error:"Enter your administrator email address."});
      await guard(req,"email:"+email);
      try { await verify(); } catch {
        return res.status(503).json({error:"Password reset email is temporarily unavailable. Please contact your administrator or try again later."});
      }
      const [admin] = await rows(pool,"SELECT id,email FROM vp_admins WHERE email=? AND enabled=1",[email]);
      if(admin) {
        const token = random();
        await pool.execute("INSERT INTO vp_admin_password_resets (admin_id,token_hash,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 MINUTE)) ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expires_at=VALUES(expires_at)",[admin.id,hash(token)]);
        try {
          await send(admin.email, new URL("/dashboard/reset-password",process.env.APP_URL || "http://localhost:3050").href + "#" + token);
        } catch {
          await pool.execute("DELETE FROM vp_admin_password_resets WHERE token_hash=?",[hash(token)]);
          await audit(pool,admin.id,"admin.password-reset.delivery-failed");
        }
      }
      res.json({message:"If this email belongs to an active administrator, a reset link will arrive shortly. Check your spam folder too."});
    }),
    reset: wrap(async (req,res) => {
      const {token,password} = req.body;
      await guard(req,"token:"+String(token));
      if(typeof token!=="string" || !/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({error:"This reset link is invalid or expired. Request a new one."});
      if(typeof password!=="string" || password.length<12 || Buffer.byteLength(password)>72) return res.status(400).json({error:"Use at least 12 characters and no more than 72 bytes."});
      const passwordHash = await bcrypt.hash(password,12);
      const changed = await transaction(pool,async db => {
        const [reset] = await rows(db,"SELECT r.admin_id FROM vp_admin_password_resets r JOIN vp_admins a ON a.id=r.admin_id WHERE r.token_hash=? AND r.expires_at>UTC_TIMESTAMP() AND a.enabled=1 FOR UPDATE",[hash(token)]);
        if(!reset) return false;
        await db.execute("UPDATE vp_admins SET password_hash=? WHERE id=?",[passwordHash,reset.admin_id]);
        await db.execute("DELETE FROM vp_admin_sessions WHERE admin_id=?",[reset.admin_id]);
        await db.execute("DELETE FROM vp_admin_password_resets WHERE admin_id=?",[reset.admin_id]);
        await audit(db,reset.admin_id,"admin.password-reset.completed");
        return true;
      });
      if(!changed) return res.status(400).json({error:"This reset link is invalid or expired. Request a new one."});
      res.json({message:"Password updated. You can now sign in with your new password."});
    }),
  };
}
module.exports = {passwordReset};
