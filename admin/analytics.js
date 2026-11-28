"use strict";
const { rows } = require("./db");
const DAY = 86400000,
  OFFSET = 10 * 3600000;
const sqlDate = (d) => new Date(d).toISOString().slice(0, 19).replace("T", " ");
function period(query = {}, now = Date.now()) {
  const local = new Date(now + OFFSET),
    today =
      Date.UTC(
        local.getUTCFullYear(),
        local.getUTCMonth(),
        local.getUTCDate(),
      ) - OFFSET;
  const month =
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET;
  let start,
    end = Math.floor(now / 1000) * 1000 + 1000;
  switch (query.period || "30d") {
    case "today":
      start = today;
      break;
    case "yesterday":
      start = today - DAY;
      end = today;
      break;
    case "7d":
      start = today - 6 * DAY;
      break;
    case "30d":
      start = today - 29 * DAY;
      break;
    case "month":
      start = month;
      break;
    case "last-month":
      start =
        Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1) - OFFSET;
      end = month;
      break;
    case "year":
      start = Date.UTC(local.getUTCFullYear(), 0, 1) - OFFSET;
      break;
    case "all":
      start = Date.UTC(2000, 0, 1);
      break;
    case "custom": {
      if (
        ![query.start, query.end].every(
          (x) =>
            /^\d{4}-\d{2}-\d{2}$/.test(x || "") &&
            Number.isFinite(Date.parse(x)) &&
            new Date(x).toISOString().slice(0, 10) === x,
        )
      )
        throw Object.assign(new Error("Valid start/end dates required"), {
          status: 400,
        });
      start = Date.parse(query.start) - OFFSET;
      end = Date.parse(query.end) - OFFSET + DAY;
      break;
    }
    default:
      throw Object.assign(new Error("Unknown reporting period"), {
        status: 400,
      });
  }
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end ||
    start < Date.UTC(2000, 0, 1) ||
    end > now + DAY
  )
    throw Object.assign(new Error("Invalid reporting range"), { status: 400 });
  return {
    start: sqlDate(start),
    end: sqlDate(end),
    previousStart: sqlDate(start - (end - start)),
    previousEnd: sqlDate(start),
    timezone: "Australia/Brisbane",
    comparison: query.period !== "all",
  };
}
async function counters(db, start, end) {
  const [[users], [events]] = await Promise.all([
    rows(
      db,
      "SELECT COUNT(*) AS newUsers FROM users WHERE createdAt>=? AND createdAt<?",
      [start, end],
    ),
    rows(
      db,
      `SELECT COALESCE(SUM(IF(kind='cover_letter',quantity,0)),0) AS coverLetters,
      COALESCE(SUM(IF(kind='response',quantity,0)),0) AS responses,
      COALESCE(SUM(IF(kind='submission',1,0)),0) AS submitted,
      COUNT(DISTINCT user_id) AS activeUsers,
      COUNT(DISTINCT IF(kind='cover_letter',user_id,NULL)) AS letterUsers,
      COUNT(DISTINCT IF(kind='response',user_id,NULL)) AS responseUsers
      FROM vp_events WHERE created_at>=? AND created_at<?`,
      [start, end],
    ),
  ]);
  const [returning] = await rows(
    db,
    `SELECT COUNT(DISTINCT e.user_id) AS returningUsers FROM vp_events e
    WHERE e.created_at>=? AND e.created_at<? AND EXISTS(SELECT 1 FROM vp_events old WHERE old.user_id=e.user_id AND old.created_at<?)`,
    [start, end, start],
  );
  const [first] = await rows(
    db,
    `SELECT COUNT(DISTINCT e.user_id) AS firstLetterUsers FROM vp_events e WHERE e.kind='cover_letter' AND e.created_at>=? AND e.created_at<? AND NOT EXISTS(SELECT 1 FROM vp_events old WHERE old.user_id=e.user_id AND old.kind='cover_letter' AND old.created_at<?)`,
    [start, end, start],
  );
  return Object.fromEntries(
    Object.entries({ ...users, ...events, ...returning, ...first }).map(
      ([k, v]) => [k, Number(v)],
    ),
  );
}
async function analytics(db, query) {
  const range = period(query);
  const [current, previous, total, metadata] = await Promise.all([
    counters(db, range.start, range.end),
    range.comparison
      ? counters(db, range.previousStart, range.previousEnd)
      : null,
    rows(db, "SELECT COUNT(*) AS totalUsers FROM users"),
    rows(db, "SELECT value FROM vp_metadata WHERE name='tracking_started'"),
  ]);
  const grain = ["day", "week", "month"].includes(query.grain)
    ? query.grain
    : "day";
  const dateExpr = (field) =>
    grain === "month"
      ? `DATE_FORMAT(DATE_ADD(${field},INTERVAL 10 HOUR),'%Y-%m')`
      : grain === "week"
        ? `DATE_FORMAT(DATE_ADD(${field},INTERVAL 10 HOUR),'%x-W%v')`
        : `DATE(DATE_ADD(${field},INTERVAL 10 HOUR))`;
  const [series, registrations, status, engagement, subscriptionDistribution] =
    await Promise.all([
      rows(
        db,
        `SELECT ${dateExpr("created_at")} AS day,kind,SUM(quantity) AS count,COUNT(DISTINCT user_id) AS users FROM vp_events WHERE created_at>=? AND created_at<? GROUP BY day,kind ORDER BY day LIMIT 10000`,
        [range.start, range.end],
      ),
      rows(
        db,
        `SELECT ${dateExpr("createdAt")} AS day,COUNT(*) AS count FROM users WHERE createdAt>=? AND createdAt<? GROUP BY day ORDER BY day LIMIT 10000`,
        [range.start, range.end],
      ),
      rows(
        db,
        "SELECT status,COUNT(*) AS count FROM applications GROUP BY status",
      ),
      rows(
        db,
        `SELECT ${dateExpr("e.created_at")} AS day,COUNT(DISTINCT e.user_id) AS active,
      COUNT(DISTINCT IF(EXISTS(SELECT 1 FROM vp_events old WHERE old.user_id=e.user_id AND old.created_at<?),e.user_id,NULL)) AS returningUsers
      FROM vp_events e WHERE e.created_at>=? AND e.created_at<? GROUP BY day ORDER BY day LIMIT 10000`,
        [range.start, range.start, range.end],
      ),
      rows(
        db,
        "SELECT COALESCE(p.name,'Free') AS plan,COUNT(*) AS count FROM users u LEFT JOIN vp_subscriptions s ON s.user_id=u.id LEFT JOIN vp_plans p ON p.id=s.plan_id GROUP BY plan",
      ),
    ]);
  const comparison = Object.fromEntries(
    Object.keys(current).map((k) => [
      k,
      !previous || !previous[k]
        ? null
        : Math.round(((current[k] - previous[k]) / previous[k]) * 1000) / 10,
    ]),
  );
  return {
    range,
    current,
    previous,
    comparison,
    totalUsers: Number(total[0].totalUsers),
    averageLettersPerActiveUser: current.activeUsers
      ? current.coverLetters / current.activeUsers
      : 0,
    series,
    registrations,
    engagement,
    subscriptionDistribution,
    legacyApplicationStatuses: status,
    trackingStarted: metadata[0]?.value,
    grain,
    revenue: null,
    note: "Document and submission metrics start at tracking activation; historical exports and submissions cannot be reconstructed reliably.",
  };
}
function pagination(query) {
  const page = Number(query.page || 1),
    size = Number(query.size || 25);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > 100000 ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 100
  )
    throw Object.assign(new Error("Invalid pagination"), { status: 400 });
  return { page, size, offset: (page - 1) * size };
}
function customerFilter(query) {
  const where = ["1=1"],
    params = [];
  if (query.search) {
    where.push("(u.username LIKE ? OR u.id=?)");
    params.push(
      "%" + String(query.search).slice(0, 190) + "%",
      String(query.search).slice(0, 50),
    );
  }
  if (query.status) {
    if (!["active", "suspended"].includes(query.status))
      throw Object.assign(new Error("Invalid status"), { status: 400 });
    where.push("COALESCE(s.status,'active')=?");
    params.push(query.status);
  }
  if (query.consent === "yes" || query.consent === "no") {
    where.push("COALESCE(s.marketing_consent,0)=?");
    params.push(query.consent === "yes" ? 1 : 0);
  }
  if (query.never === "true")
    where.push(
      "NOT EXISTS(SELECT 1 FROM vp_events e WHERE e.user_id=u.id AND e.kind IN ('cover_letter','response'))",
    );
  if (query.inactive) {
    const days = Number(query.inactive);
    if (!Number.isInteger(days) || days < 1 || days > 3650)
      throw Object.assign(new Error("Invalid inactivity days"), {
        status: 400,
      });
    where.push(
      "NOT EXISTS(SELECT 1 FROM vp_events e WHERE e.user_id=u.id AND e.created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL ? DAY))",
    );
    params.push(days);
  }
  if (query.plan) {
    where.push(
      "COALESCE((SELECT plan_id FROM vp_subscriptions sub WHERE sub.user_id=u.id),'free')=?",
    );
    params.push(String(query.plan).slice(0, 36));
  }
  for (const [key, op] of [
    ["registeredAfter", ">="],
    ["registeredBefore", "<"],
  ])
    if (query[key]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(query[key]))
        throw Object.assign(new Error("Invalid registration date"), {
          status: 400,
        });
      where.push(`u.createdAt${op}?`);
      params.push(
        sqlDate(
          Date.parse(query[key]) -
            OFFSET +
            (key === "registeredBefore" ? DAY : 0),
        ),
      );
    }
  return { where: where.join(" AND "), params };
}
async function users(db, query) {
  const paging = pagination(query),
    f = customerFilter(query);
  const join = "FROM users u LEFT JOIN vp_customer_state s ON s.user_id=u.id";
  const [count] = await rows(
    db,
    `SELECT COUNT(*) AS total ${join} WHERE ${f.where}`,
    f.params,
  );
  const items = await rows(
    db,
    `SELECT u.id,u.username AS email,u.createdAt,COALESCE(s.status,'active') AS status,
    COALESCE(s.marketing_consent,0) AS marketingConsent,
    COALESCE((SELECT plan_id FROM vp_subscriptions sub WHERE sub.user_id=u.id),'free') AS plan,
    (SELECT MAX(e.created_at) FROM vp_events e WHERE e.user_id=u.id) AS lastActivity,
    (SELECT COALESCE(SUM(e.quantity),0) FROM vp_events e WHERE e.user_id=u.id AND e.kind='cover_letter') AS coverLetters,
    (SELECT COALESCE(SUM(e.quantity),0) FROM vp_events e WHERE e.user_id=u.id AND e.kind='response') AS responses,
    (SELECT COUNT(*) FROM vp_events e WHERE e.user_id=u.id AND e.kind='submission') AS submitted
    ${join} WHERE ${f.where} ORDER BY u.createdAt DESC,u.id LIMIT ${paging.size} OFFSET ${paging.offset}`,
    f.params,
  );
  return { ...paging, total: Number(count.total), items };
}
async function recordEvent(db, userId, kind, eventKey, quantity = 1) {
  if (
    !["cover_letter", "response", "submission", "login"].includes(kind) ||
    typeof eventKey !== "string" ||
    !/^[\w:.-]{1,100}$/.test(eventKey) ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 100
  )
    throw Object.assign(new Error("Invalid event"), { status: 400 });
  await db.execute(
    "INSERT INTO vp_events (user_id,kind,event_key,quantity,created_at) VALUES (?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE id=id",
    [userId, kind, eventKey, quantity],
  );
}
module.exports = {
  period,
  counters,
  analytics,
  pagination,
  users,
  customerFilter,
  recordEvent,
};
