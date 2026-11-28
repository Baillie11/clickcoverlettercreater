(() => {
  const params = new URLSearchParams(location.search),
    key = "vp-consented-attribution";
  const hasCampaign = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
  ].some((k) => params.has(k));
  window.vpAttribution = () => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key));
      return saved && Date.now() - saved.savedAt < 1800000 ? saved.data : null;
    } catch {
      return null;
    }
  };
  if (hasCampaign && !window.vpAttribution()) {
    const panel = document.createElement("section");
    panel.className = "privacy-preferences";
    const text = document.createElement("p");
    text.textContent =
      "May VitaePro remember this campaign link for 30 minutes to understand how you found us? Only campaign labels and the referring website are saved; your documents are never included.";
    const yes = document.createElement("button");
    yes.textContent = "Allow campaign attribution";
    const no = document.createElement("button");
    no.textContent = "No thanks";
    yes.onclick = () => {
      const data = { consented: true, referrer: document.referrer };
      for (const k of ["source", "medium", "campaign", "content", "term"])
        data[k] = (params.get("utm_" + k) || "").slice(0, 100);
      sessionStorage.setItem(
        key,
        JSON.stringify({ savedAt: Date.now(), data }),
      );
      panel.remove();
    };
    no.onclick = () => panel.remove();
    panel.append(text, yes, no);
    document.body.append(panel);
  }
  if (location.pathname.endsWith("profile.html")) {
    const panel = document.createElement("section");
    panel.className = "privacy-preferences";
    const text = document.createElement("p");
    text.textContent =
      "Optional VitaePro product updates and feedback invitations. You can withdraw consent at any time.";
    const button = document.createElement("button");
    button.textContent = "Manage email preference";
    button.onclick = async () => {
      try {
        const token = localStorage.getItem("authToken");
        if (!token) throw new Error("Please sign in first");
        const headers = {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        };
        const current = await fetch("/user/marketing-consent", { headers });
        if (!current.ok) throw new Error("Unable to load preferences");
        const state = await current.json();
        const consent = confirm(
          state.consent
            ? "You currently allow optional emails. OK keeps consent; Cancel withdraws it."
            : "Allow optional product updates and feedback invitations?",
        );
        const result = await fetch("/user/marketing-consent", {
          method: "POST",
          headers,
          body: JSON.stringify({ consent }),
        });
        if (!result.ok) throw new Error("Could not save your preference");
        text.textContent = consent
          ? "Preference saved: optional emails allowed."
          : "Preference saved: optional emails declined.";
      } catch (e) {
        text.textContent = e.message;
      }
    };
    panel.append(text, button);
    document.body.append(panel);
  }
})();
