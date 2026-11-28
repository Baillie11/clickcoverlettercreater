"use strict";
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let session,
  page = 1;
const sections = [
  ["", "Overview", "◈"],
  ["users", "Users", "♙"],
  ["cover-letters", "Cover Letters", "▤"],
  ["responses", "Responses", "☷"],
  ["applications", "Job Applications", "▣"],
  ["subscriptions", "Subscriptions", "◇"],
  ["communications", "Communications", "✉"],
  ["clicksurvey", "ClickSurvey", "◎"],
  ["marketing", "Marketing Analytics", "↗"],
  ["settings", "Settings", "⚙"],
];
const section = location.pathname.split("/")[2] || "";
async function api(path, body) {
  const response = await fetch("/dashboard/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(session ? { "X-CSRF-Token": session.csrf } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== "login")
      location.assign("/dashboard/login");
    throw new Error(result.error || "Request failed");
  }
  return result;
}
function notify(message, error = false) {
  $("#notice").textContent = message;
  $("#notice").classList.toggle("error", error);
}
function table(columns, items) {
  return items.length
    ? `<table><thead><tr>${columns.map((c) => `<th>${esc(c[0])}</th>`).join("")}</tr></thead><tbody>${items.map((item) => `<tr>${columns.map((c) => `<td>${c[2] ? c[2](item) : esc(item[c[1]])}</td>`).join("")}</tr>`).join("")}</tbody></table>`
    : '<div class="empty">No records match this view.</div>';
}
function card(label, value, caption) {
  return `<div class="card"><span class="label">${esc(label)}</span><strong>${value == null ? "—" : Number(value).toLocaleString("en-AU", { maximumFractionDigits: 1 })}</strong><small>${esc(caption)}</small></div>`;
}
function change(value) {
  return value == null
    ? "No comparable previous period"
    : `${value > 0 ? "+" : ""}${value}% vs previous period`;
}
function list(items) {
  return `<ul class="metric-list">${items.map(([k, v]) => `<li><span>${esc(k)}</span><b>${esc(v)}</b></li>`).join("")}</ul>`;
}
function dates() {
  return new URLSearchParams(new FormData($("#period-form"))).toString();
}
function chart(series) {
  if (!series.length)
    return '<div class="empty">No activity recorded in this period.</div>';
  const max = Math.max(...series.map((x) => Number(x.count)), 1);
  // SVG attributes avoid inline CSS under the strict Content Security Policy.
  const step = 710 / series.length,
    width = Math.min(36, Math.max(1, step - 3));
  return `<svg viewBox="0 0 760 240" role="img" aria-label="Activity over time"><line x1="35" y1="215" x2="750" y2="215" stroke="#dce4df"/><line x1="35" y1="25" x2="750" y2="25" stroke="#edf0ee"/><text x="0" y="30" fill="#637080" font-size="12">${max}</text><text x="15" y="218" fill="#637080" font-size="12">0</text>${series.map((x, i) => `<rect tabindex="0" fill="#0f766e" rx="3" x="${35 + i * step + (step - width) / 2}" y="${215 - (Number(x.count) / max) * 190}" width="${width}" height="${(Number(x.count) / max) * 190}"><title>${esc(x.day)}: ${esc(x.count)}</title></rect>`).join("")}</svg><div class="chart-caption"><span>${esc(series[0].day)}</span><span>${esc(series.at(-1).day)}</span></div>`;
}
async function overview() {
  const data = await api(
    "analytics?" + dates() + "&grain=" + ($("#grain")?.value || "day"),
  );
  notify(
    `${data.note} Tracking started: ${data.trackingStarted || "not available"} UTC.`,
  );
  const c = data.current,
    selected =
      section === "responses"
        ? "response"
        : section === "applications"
          ? "submission"
          : "cover_letter";
  $("#content").innerHTML =
    `<div class="cards">${card("Total Users", data.totalUsers, `${c.newUsers} registered in this period`)}${card("Cover Letters Created", c.coverLetters, change(data.comparison.coverLetters))}${card("Responses Created", c.responses, change(data.comparison.responses))}${card("Jobs Applied For", c.submitted, change(data.comparison.submitted))}</div>
  <div class="grid"><section class="panel"><div class="toolbar"><div><h2>${esc(section === "responses" ? "Responses generated" : section === "applications" ? "Confirmed submissions" : "Cover letter creation")}</h2><p>Recorded activity across every user account.</p></div><label>Group by<select id="grain"><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></label></div>${chart(data.series.filter((x) => x.kind === selected))}</section><section class="panel"><h2>Engagement at a glance</h2>${list(
    [
      ["Active users", c.activeUsers],
      ["Returning users", c.returningUsers],
      ["First observed active users", c.activeUsers - c.returningUsers],
      ["Letters per active user", data.averageLettersPerActiveUser.toFixed(1)],
      ["Letter feature users", c.letterUsers],
      ["Response feature users", c.responseUsers],
      ["First-time letter users", c.firstLetterUsers],
      ["Returning letter users", c.letterUsers - c.firstLetterUsers],
      [
        "Letters per generating user",
        c.letterUsers ? (c.coverLetters / c.letterUsers).toFixed(1) : "0",
      ],
      [
        "Responses per generating user",
        c.responseUsers ? (c.responses / c.responseUsers).toFixed(1) : "0",
      ],
    ],
  )}</section></div>
  <div class="grid"><section class="panel"><h2>Active users over time</h2>${chart(data.engagement.map((x) => ({ day: x.day, count: x.active })))}</section><section class="panel"><h2>Returning users over time</h2><p>Users with recorded activity before the selected period.</p>${chart(data.engagement.map((x) => ({ day: x.day, count: x.returningUsers })))}</section></div><div class="grid"><section class="panel"><h2>Registration growth</h2><p>${esc(change(data.comparison.newUsers))}</p>${chart(data.registrations)}</section><section class="panel"><h2>Subscription distribution</h2>${list(data.subscriptionDistribution.map((x) => [x.plan, x.count]))}<h2>Reporting integrity</h2><p>Successful PDF receipts and AI response batches are measured separately from saved application records.</p>${list(
    [
      ["Historical submissions", "Unverified"],
      ["Billing", "Not activated"],
      ["Monthly recurring revenue", "Unavailable"],
    ],
  )}<p>Anonymous visits and guest exports are not measured.</p></section></div>`;
  if (section === "applications")
    $("#content").insertAdjacentHTML(
      "beforeend",
      `<section class="panel"><h2>Saved application statuses</h2><p>All-time legacy records; these statuses do not prove submission.</p>${table(
        [
          ["Status", "status"],
          ["Saved records", "count"],
        ],
        data.legacyApplicationStatuses,
      )}</section>`,
    );
  $("#grain").value = data.grain;
  $("#grain").onchange = () => overview().catch((e) => notify(e.message, true));
}
async function userDirectory() {
  const id = location.pathname.split("/")[3];
  if (id) {
    const u = await api("users/" + encodeURIComponent(id));
    $("#content").innerHTML =
      `<section class="panel"><h2>${esc(u.email)}</h2>${list([
        ["User ID", u.id],
        ["Registered", u.createdAt],
        ["Status", u.status],
        ["Marketing consent", u.marketingConsent ? "Yes" : "No"],
        ["Subscription", u.subscription.name + " / " + u.subscription.status],
      ])}<div class="toolbar"><button id="status-change">${u.status === "active" ? "Suspend" : "Reactivate"} account</button><a href="/dashboard/communications?user=${encodeURIComponent(u.id)}">Compose email</a></div><h2>Recorded feature usage</h2>${table(
        [
          ["Feature", "kind"],
          ["Count", "count"],
        ],
        u.counts,
      )}<h2>Email history</h2>${table(
        [
          ["Subject", "subject"],
          ["Status", "status"],
          ["Sent (UTC)", "sent_at"],
        ],
        u.emails,
      )}<p>ClickSurvey feedback is not linked to customer identities.</p><h2>Recent activity</h2>${table(
        [
          ["Type", "kind"],
          ["Quantity", "quantity"],
          ["At (UTC)", "created_at"],
        ],
        u.activity,
      )}</section>`;
    $("#status-change").onclick = async () => {
      if (confirm(`Change account status for ${u.email}?`)) {
        await api("users/" + encodeURIComponent(id) + "/status", {
          status: u.status === "active" ? "suspended" : "active",
        });
        await userDirectory();
      }
    };
    return;
  }
  if (!$("#user-filters"))
    $("#content").innerHTML =
      `<section class="panel"><form id="user-filters" class="toolbar"><label>Search<input name="search" placeholder="Email or user ID"></label><label>Status<select name="status"><option value="">All accounts</option><option>active</option><option>suspended</option></select></label><label>Marketing consent<select name="consent"><option value="">Any</option><option value="yes">Yes</option><option value="no">No</option></select></label><label>Plan ID<input name="plan" placeholder="Any plan"></label><label>Registered from<input name="registeredAfter" type="date"></label><label>Registered through<input name="registeredBefore" type="date"></label><label>Inactive days<input type="number" name="inactive" min="1" max="3650"></label><label class="check"><input type="checkbox" name="never" value="true">No recorded documents</label><button>Search</button></form><button id="export-users" class="quiet">Export this page as CSV</button><div id="user-table"></div><div class="pagination"><button id="prev" class="quiet">← Previous</button><span id="page"></span><button id="next" class="quiet">Next →</button></div></section>`;
  const q = new URLSearchParams(new FormData($("#user-filters")));
  q.set("page", page);
  const data = await api("users?" + q);
  $("#user-table").innerHTML = table(
    [
      [
        "Email",
        "email",
        (u) =>
          `<a href="/dashboard/users/${encodeURIComponent(u.id)}">${esc(u.email)}</a>`,
      ],
      ["Registered", "createdAt"],
      ["Last activity", "lastActivity"],
      ["Letters", "coverLetters"],
      ["Responses", "responses"],
      ["Submitted", "submitted"],
      ["Plan", "plan"],
      ["Status", "status"],
    ],
    data.items,
  );
  $("#export-users").onclick = () =>
    downloadCSV("vitaepro-users-page-" + page + ".csv", data.items);
  $("#page").textContent = `Page ${page} · ${data.total} users`;
  $("#prev").disabled = page === 1;
  $("#next").disabled = page * data.size >= data.total;
  $("#prev").onclick = () => {
    page--;
    userDirectory().catch((e) => notify(e.message, true));
  };
  $("#next").onclick = () => {
    page++;
    userDirectory().catch((e) => notify(e.message, true));
  };
  $("#user-filters").onsubmit = (e) => {
    e.preventDefault();
    page = 1;
    userDirectory().catch((e) => notify(e.message, true));
  };
}
async function settings() {
  const data = await api("settings");
  $("#content").innerHTML =
    `<section class="panel"><h2>Administrators</h2><p>New administrators are created using the server-side provisioning command.</p>${table(
      [
        ["Email", "email"],
        ["Role", "role"],
        ["Enabled", "enabled"],
        [
          "Access",
          "",
          (a) =>
            `<button class="quiet" data-admin="${esc(a.id)}" data-role="${esc(a.role)}" data-enabled="${a.enabled}">Edit access</button>`,
        ],
      ],
      data.administrators,
    )}<h2>Recent audit events</h2>${table(
      [
        ["Actor", "actor"],
        ["Action", "action"],
        ["Target", "target"],
        ["At (UTC)", "created_at"],
      ],
      data.audit,
    )}</section>`;
  document.querySelectorAll("[data-admin]").forEach(
    (b) =>
      (b.onclick = async () => {
        const role = prompt(
          "Role: super, administrator or analyst",
          b.dataset.role,
        );
        if (!role) return;
        const choice = prompt(
          "Access: enabled or disabled",
          b.dataset.enabled === "1" ? "enabled" : "disabled",
        );
        if (!["enabled", "disabled"].includes(choice)) return;
        const enabled = choice === "enabled";
        await api("administrators/" + b.dataset.admin, { role, enabled });
        await settings();
      }),
  );
}
async function render() {
  try {
    if (
      ["", "analytics", "cover-letters", "responses", "applications"].includes(
        section,
      )
    )
      await overview();
    else if (section === "users") await userDirectory();
    else if (section === "settings") await settings();
    else await commercial(section);
  } catch (e) {
    notify(e.message, true);
  }
}
async function commercial() {
  $("#content").innerHTML =
    '<div class="panel empty">This module is being configured.</div>';
}
async function start() {
  if (section === "login") {
    $("#login").hidden = false;
    $("#login-form").onsubmit = async (e) => {
      e.preventDefault();
      const button = e.target.querySelector("button");
      button.disabled = true;
      try {
        await api("login", Object.fromEntries(new FormData(e.target)));
        location.assign("/dashboard");
      } catch (err) {
        $("#login-error").textContent = err.message;
      } finally {
        button.disabled = false;
      }
    };
    return;
  }
  try {
    session = await api("session");
  } catch {
    return;
  }
  $("#shell").hidden = false;
  $("#identity").textContent = `${session.email} · ${session.role}`;
  $("#nav").innerHTML = sections
    .filter(
      ([key]) =>
        session.role !== "analyst" ||
        [
          "",
          "cover-letters",
          "responses",
          "applications",
          "marketing",
          "subscriptions",
          "clicksurvey",
        ].includes(key),
    )
    .filter(([key]) => key !== "settings" || session.role === "super")
    .map(
      ([key, label, icon]) =>
        `<a href="/dashboard${key ? "/" + key : ""}" class="${section === key ? "active" : ""}" ${section === key ? 'aria-current="page"' : ""}><span class="nav-icon">${icon}</span>${label}</a>`,
    )
    .join("");
  $("#title").textContent =
    sections.find((x) => x[0] === section)?.[1] || "Analytics";
  $("#logout").onclick = async () => {
    await api("logout", {});
    location.assign("/dashboard/login");
  };
  $("#period").onchange = () => {
    $("#custom-dates").hidden = $("#period").value !== "custom";
    if ($("#period").value !== "custom") render();
  };
  $("#period-form").onsubmit = (e) => {
    e.preventDefault();
    render();
  };
  await render();
}
document.addEventListener("DOMContentLoaded", start);

function downloadCSV(filename, items) {
  if (!items.length) return;
  const fields = Object.keys(items[0]);
  const cell = (v) =>
    '"' +
    String(v ?? "")
      .replace(/^[=+@\-\t\r]/, (s) => "'" + s)
      .replaceAll('"', '""') +
    '"';
  const content = [fields, ...items.map((x) => fields.map((k) => x[k]))]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
