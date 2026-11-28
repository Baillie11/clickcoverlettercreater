"use strict";
commercial = async function (section) {
  if (section === "subscriptions") return subscriptions();
  if (section === "communications") return communications();
  if (section === "clicksurvey") return surveys();
  if (section === "marketing") return marketing();
};
async function subscriptions() {
  const data = await api("subscriptions");
  notify(
    "Draft configuration only. Billing and quota enforcement are inactive; existing free access is preserved.",
  );
  $("#content").innerHTML = `<div class="cards">${data.plans
    .map((p) =>
      card(
        p.name,
        data.distribution
          .filter((d) => d.plan === p.id)
          .reduce((n, d) => n + Number(d.count), 0),
        "Assigned users · " + p.status,
      ),
    )
    .join("")}</div><section class="panel"><h2>Plan catalogue</h2>${table(
    [
      ["Plan", "name"],
      [
        "Price",
        "",
        (p) =>
          `A$${(p.price_cents / 100).toFixed(2)} / ${esc(p.billing_interval)}`,
      ],
      ["Allowances", "entitlements"],
      ["Status", "status"],
      [
        "Edit",
        "",
        (p) =>
          session.role === "super"
            ? `<button class="quiet" data-plan="${esc(p.id)}">Edit draft</button>`
            : "Read only",
      ],
    ],
    data.plans,
  )}<h2>Assignment distribution</h2>${table(
    [
      ["Plan", "plan"],
      ["Status", "status"],
      ["Users", "count"],
    ],
    data.distribution,
  )}</section>${session.role === "super" ? `<section class="panel"><h2 id="plan-title">Create a draft plan</h2><form id="plan-form" class="form-grid"><input name="id" type="hidden"><label>Name<input name="name" required maxlength="100"></label><label>Price in AUD cents<input name="priceCents" type="number" min="0" max="1000000" value="0" required></label><label>Billing interval<select name="interval"><option value="month">Monthly</option><option value="year">Annual</option></select></label><label>Feature allowances (JSON)<textarea name="entitlements">{"coverLetters":null,"responses":null}</textarea></label><button>Save draft</button></form><h2>Assign draft entitlements</h2><p>Assignments are recorded for planning and do not restrict access.</p><form id="assignment-form" class="toolbar"><label>User ID<input name="userId" required></label><label>Plan<select name="planId">${data.plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label><label>Status<select name="status"><option>free</option><option>trial</option><option>cancelled</option></select></label><label>Trial ends<input type="date" name="trialEnds"></label><label>Renews<input type="date" name="renewsAt"></label><button>Save assignment</button></form></section>` : ""}`;
  if ($("#plan-form")) {
    $("#plan-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const p = Object.fromEntries(new FormData(e.target));
        p.priceCents = Number(p.priceCents);
        p.entitlements = JSON.parse(p.entitlements);
        if (!p.id) delete p.id;
        await api("plans", p);
        await subscriptions();
      } catch (e) {
        notify(e.message, true);
      }
    };
    document.querySelectorAll("[data-plan]").forEach(
      (b) =>
        (b.onclick = () => {
          const p = data.plans.find((p) => p.id === b.dataset.plan),
            f = $("#plan-form");
          f.elements.id.value = p.id;
          f.elements.name.value = p.name;
          f.elements.priceCents.value = p.price_cents;
          f.elements.interval.value = p.billing_interval;
          f.elements.entitlements.value = p.entitlements;
          $("#plan-title").textContent = "Edit " + p.name;
          f.scrollIntoView();
        }),
    );
    $("#assignment-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const p = Object.fromEntries(new FormData(e.target));
        await api("users/" + encodeURIComponent(p.userId) + "/subscription", p);
        notify("Draft assignment saved; free access unchanged.");
      } catch (e) {
        notify(e.message, true);
      }
    };
  }
}
async function communications() {
  const data = await api("communications");
  notify(
    `Dispatch ${data.dispatchEnabled ? "configured" : "disabled"} · Bulk email ${data.bulkEnabled ? "configured" : "disabled"}. Preview and save drafts before authorising a send.`,
  );
  $("#content").innerHTML =
    `<div class="grid"><section class="panel"><h2>Compose a communication</h2><form id="compose" class="form-grid"><label>Template<select id="template"><option value="">Start from scratch</option>${data.templates.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select></label><label>Message type<select name="kind"><option value="marketing">Marketing (consent required)</option><option value="service">Service (one selected user)</option></select></label><label class="full">User IDs (optional, comma separated)<input name="userIds" value="${esc(new URLSearchParams(location.search).get("user") || "")}" placeholder="Leave blank for a marketing segment"></label><label>Segment<select name="segment"><option value="all">All eligible users</option><option value="recent">Registered in last 7 days</option><option value="never">No recorded documents</option><option value="first">First document</option><option value="high">Highly active</option><option value="inactive">Inactive for 30 days</option><option value="free">Free users</option><option value="trial">Trial users</option><option value="active">Paying users</option></select></label><label>Subject<input name="subject" maxlength="200" required></label><label class="full">Message<textarea name="body" maxlength="20000" required></textarea></label><div class="toolbar full"><button type="button" id="preview-audience">Preview recipients</button><button type="submit" id="save-draft" disabled>Save draft</button><button type="button" class="quiet" id="save-template">Save template</button><button type="button" class="quiet" id="test-email">Send test</button></div></form><p id="recipient-count">Preview the audience to calculate eligible recipients.</p></section><section class="panel"><h2>Message preview</h2><div class="preview" id="message-preview">Your message will appear here.</div><p>Messages are sent with VitaePro sender details, business address and an unsubscribe link. HTML entered here is treated as text.</p></section></div><section class="panel"><h2>Communication history</h2>${table(
      [
        ["Subject", "subject"],
        ["Type", "kind"],
        ["Recipients", "recipient_count"],
        ["Status", "status"],
        ["Created (UTC)", "created_at"],
        [
          "Action",
          "",
          (c) =>
            c.status === "draft"
              ? `<button class="quiet" data-send="${esc(c.id)}" data-count="${c.recipient_count}">Authorise send</button>`
              : "—",
        ],
      ],
      data.campaigns,
    )}<h2>Delivery status</h2>${table(
      [
        ["Status", "status"],
        ["Messages", "count"],
      ],
      data.delivery,
    )}<p>Sent means the provider accepted the message; inbox delivery is not confirmed.</p></section>`;
  let previewHash = null,
    requestId = crypto.randomUUID();
  function values() {
    const p = Object.fromEntries(new FormData($("#compose"))),
      filters = {};
    if (p.segment === "recent")
      filters.registeredAfter = new Date(Date.now() - 7 * 86400000)
        .toISOString()
        .slice(0, 10);
    if (p.segment === "never") filters.never = "true";
    if (p.segment === "inactive") filters.inactive = "30";
    if (["first", "high"].includes(p.segment)) filters.activity = p.segment;
    if (["free", "trial", "active"].includes(p.segment))
      filters.subscriptionStatus = p.segment;
    return {
      subject: p.subject,
      body: p.body,
      audience: {
        kind: p.kind,
        userIds: p.userIds
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        filters,
      },
    };
  }
  $("#compose").oninput = () => {
    previewHash = null;
    requestId = crypto.randomUUID();
    $("#save-draft").disabled = true;
    const v = values();
    $("#message-preview").textContent = v.subject + "\n\n" + v.body;
  };
  $("#preview-audience").onclick = async () => {
    try {
      const p = await api("communications/preview", values().audience);
      previewHash = p.previewHash;
      $("#recipient-count").textContent =
        `${p.count} eligible recipients. Consent and suppression are checked again before delivery.`;
      $("#save-draft").disabled = p.count === 0;
    } catch (e) {
      notify(e.message, true);
    }
  };
  $("#compose").onsubmit = async (e) => {
    e.preventDefault();
    $("#save-draft").disabled = true;
    try {
      await api("communications/drafts", {
        ...values(),
        previewHash,
        requestId,
      });
      await communications();
    } catch (e) {
      notify(e.message, true);
      $("#save-draft").disabled = false;
    }
  };
  $("#template").onchange = () => {
    const t = data.templates.find((x) => x.id === $("#template").value);
    if (t) {
      $("#compose").elements.subject.value = t.subject;
      $("#compose").elements.body.value = t.body;
      $("#compose").oninput();
    }
  };
  $("#save-template").onclick = async () => {
    const name = prompt("Template name");
    if (name)
      try {
        await api("communications/templates", { ...values(), name });
        notify("Template saved.");
      } catch (e) {
        notify(e.message, true);
      }
  };
  $("#test-email").onclick = async () => {
    if (confirm("Send this test message to the configured test recipient?"))
      try {
        await api("communications/test", values());
        notify("Test email accepted by provider.");
      } catch (e) {
        notify(e.message, true);
      }
  };
  document.querySelectorAll("[data-send]").forEach(
    (b) =>
      (b.onclick = async () => {
        const confirmation = prompt(
          `Authorise delivery to ${b.dataset.count} recipients. Type SEND ${b.dataset.count}`,
        );
        if (confirmation)
          try {
            await api("communications/" + b.dataset.send + "/queue", {
              confirmation,
            });
            await communications();
          } catch (e) {
            notify(e.message, true);
          }
      }),
  );
}
async function surveys() {
  const data = await api("clicksurvey");
  notify(data.limitations);
  $("#content").innerHTML = `<div class="cards">${card(
    "Invitation events accepted",
    data.invitations
      .filter((x) => x.status === "accepted")
      .reduce((n, x) => n + Number(x.count), 0),
    "Accepted does not confirm delivery",
  )}${card("Survey responses", data.responses?.reduce((n, x) => n + Number(x.responses), 0) ?? null, data.webhookEnabled ? "Signed completion events" : "Completion integration unavailable")}${card("Completion rate", null, "Requires matched survey-level invitations")}${card("Satisfaction", null, "See survey-level ratings below")}</div><section class="panel"><h2>Feedback triggers</h2><p>Triggers are disabled by default. ClickSurvey automation rules must use sourceApp VitaePro and the matching event type.</p>${table(
    [
      ["Trigger", "name"],
      ["Enabled", "enabled"],
      ["Threshold", "threshold_value"],
      [
        "Configure",
        "",
        (t) =>
          session.role === "super"
            ? `<button class="quiet" data-trigger="${esc(t.name)}" data-threshold="${t.threshold_value}">Configure</button>`
            : "Read only",
      ],
    ],
    data.triggers,
  )}<h2>Survey-level responses</h2>${
    data.responses
      ? table(
          [
            ["Survey", "survey_id"],
            ["Responses", "responses"],
            ["Rating / 5", "satisfaction"],
          ],
          data.responses,
        )
      : "<p>Unavailable until ClickSurvey implements the documented signed completion contract.</p>"
  }</section>`;
  document.querySelectorAll("[data-trigger]").forEach(
    (b) =>
      (b.onclick = async () => {
        const threshold = Number(
          prompt("Document count or inactivity days", b.dataset.threshold),
        );
        if (!threshold) return;
        const enabled = confirm(
          "Enable this trigger? Global integration dispatch remains separately controlled.",
        );
        try {
          await api("clicksurvey/triggers/" + b.dataset.trigger, {
            threshold,
            enabled,
          });
          await surveys();
        } catch (e) {
          notify(e.message, true);
        }
      }),
  );
}
async function marketing() {
  const data = await api("marketing"),
    f = data.funnel;
  notify(
    "Attribution is captured only after explicit consent. Visitors, advertising costs and paid conversions are unavailable. These lifecycle milestones are not a sequential cohort funnel.",
  );
  $("#content").innerHTML =
    `<div class="cards">${card("Registered users", f.registered, "All time")}${card("First document users", f.firstDocument, f.registered ? `${((f.firstDocument / f.registered) * 100).toFixed(1)}% of registered users` : "No registrations")}${card("Submission users", f.submitted, "Explicitly confirmed")}${card("Returning users", f.returningUsers, "Active on two or more Brisbane dates")}</div><section class="panel"><h2>Lifecycle conversion milestones</h2>${list(
      [
        ["Website visitors", "Not measured"],
        ["Registered users", f.registered],
        ["Created a first document", f.firstDocument],
        ["Recorded a submission", f.submitted],
        ["Returning users", f.returningUsers],
        ["Trial assignments", f.trial],
        ["Paid subscriptions", "Not activated"],
        ["Cost per registration", "No advertising cost data"],
      ],
    )}<p>Document tracking starts at activation. Ratios describe observed coverage, not historical conversion performance.</p></section><section class="panel"><h2>Consented registration attribution</h2>${table(
      [
        ["Source", "source"],
        ["Medium", "medium"],
        ["Campaign", "campaign"],
        ["Registrations", "registrations"],
      ],
      data.attribution,
    )}</section>`;
}
