export function initializeLaptopTabs(root) {
  const tablist = root.querySelector(".laptop-tabs");
  if (!tablist) return;
  const tabs = [...tablist.querySelectorAll("[data-laptop-tab]")];
  const panels = new Map(
    [...root.querySelectorAll("[data-laptop-panel]")].map((panel) => [
      panel.dataset.laptopPanel,
      panel,
    ]),
  );
  const progress = root.querySelector("[data-laptop-progress]");
  const bulk = root.querySelector("[data-load-all]");
  const stop = root.querySelector("[data-stop-loading]");
  const pending = new Map();
  let stopped = false;
  let running = false;
  tablist.setAttribute("role", "tablist");
  function countLoaded() {
    return [...panels.values()].filter(
      (panel) => panel.dataset.state === "loaded",
    ).length;
  }
  function updateProgress(message = "") {
    progress.textContent = `${countLoaded()} of ${tabs.length} specification records retrieved.${message ? ` ${message}` : ""}`;
  }
  async function retrieve(id) {
    const panel = panels.get(id);
    if (panel.dataset.state === "loaded") return { ok: true };
    if (pending.has(id)) return pending.get(id);
    const operation = (async () => {
      panel.setAttribute("aria-busy", "true");
      panel.dataset.state = "loading";
      panel.replaceChildren(
        Object.assign(document.createElement("p"), {
          textContent: "Retrieving the complete specification record…",
        }),
      );
      try {
        const response = await fetch(`/api/laptops/${id}`, {
          signal: AbortSignal.timeout(20000),
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        const data = await response.json();
        if (!response.ok)
          throw Object.assign(
            new Error(data.error || "Laptop data is unavailable. Try again."),
            { status: response.status },
          );
        if (data.id !== id || typeof data.html !== "string")
          throw new Error(
            "The specification response was incomplete. Try again.",
          );
        // HTML is rendered and escaped by our server; provider strings never become markup directly.
        panel.innerHTML = data.html;
        panel.dataset.state = "loaded";
        const tab = tabs.find((item) => item.dataset.laptopTab === id);
        if (typeof data.name === "string")
          tab.querySelector(".laptop-tab-name").textContent = data.name;
        if (typeof data.cardImage === "string")
          tab.querySelector(".laptop-tab-image").outerHTML = data.cardImage;
        if (typeof data.version === "string" && data.version)
          tab.querySelector("small").textContent = data.version;
        return { ok: true };
      } catch (error) {
        panel.dataset.state = "error";
        const message = document.createElement("p");
        message.setAttribute("role", "alert");
        message.textContent = error.status
          ? error.message
          : "The connection failed. Try retrieving this laptop again.";
        const retry = Object.assign(document.createElement("button"), {
          type: "button",
          className: "button button-small",
          textContent: "Retry specifications",
        });
        retry.addEventListener("click", () => retrieve(id));
        panel.replaceChildren(message, retry);
        return { ok: false, status: error.status };
      } finally {
        panel.removeAttribute("aria-busy");
        pending.delete(id);
        if (!running) updateProgress();
      }
    })();
    pending.set(id, operation);
    return operation;
  }
  function activate(tab, changeURL = true, load = true) {
    for (const item of tabs) {
      const selected = item === tab;
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = selected ? 0 : -1;
      item.removeAttribute("aria-current");
      panels.get(item.dataset.laptopTab).hidden = !selected;
    }
    if (changeURL) history.pushState(null, "", tab.href);
    if (load) retrieve(tab.dataset.laptopTab);
  }
  tabs.forEach((tab) => {
    const panel = panels.get(tab.dataset.laptopTab);
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panel.id);
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    panel.tabIndex = 0;
    tab.addEventListener("click", (event) => {
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button
      )
        return;
      event.preventDefault();
      activate(tab);
    });
    tab.addEventListener("keydown", (event) => {
      const index = tabs.indexOf(tab);
      const next =
        event.key === "ArrowRight"
          ? (index + 1) % tabs.length
          : event.key === "ArrowLeft"
            ? (index + tabs.length - 1) % tabs.length
            : event.key === "Home"
              ? 0
              : event.key === "End"
                ? tabs.length - 1
                : null;
      if (next !== null) {
        event.preventDefault();
        tabs.forEach((item) => (item.tabIndex = -1));
        tabs[next].tabIndex = 0;
        tabs[next].focus();
        tabs[next].scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (event.key === " ") {
        event.preventDefault();
        activate(tab);
      }
    });
  });
  const initial =
    tabs.find((tab) => !panels.get(tab.dataset.laptopTab).hidden) || tabs[0];
  // Keep a server-rendered quota failure visible; retry is an explicit action.
  activate(
    initial,
    false,
    !panels.get(initial.dataset.laptopTab).querySelector('[role="alert"]'),
  );
  bulk.hidden = false;
  bulk.addEventListener("click", async () => {
    if (running) return;
    running = true;
    stopped = false;
    bulk.disabled = true;
    stop.hidden = false;
    let conclusion = "All specifications on this page retrieved.";
    try {
      for (const tab of tabs) {
        if (stopped) {
          conclusion = "Retrieval stopped. Retrieved tabs remain available.";
          break;
        }
        const result = await retrieve(tab.dataset.laptopTab);
        updateProgress("Retrieving this page…");
        if (!result.ok) {
          conclusion =
            result.status === 429
              ? "API request limit reached. Retry the remaining tabs later."
              : "Retrieval stopped after an error. Retry to continue with the remaining tabs.";
          break;
        }
      }
    } finally {
      running = false;
      bulk.disabled = false;
      stop.hidden = true;
      updateProgress(conclusion);
    }
  });
  stop.addEventListener("click", () => {
    stopped = true;
    updateProgress("Stopping after the current request…");
  });
  window.addEventListener("popstate", () => {
    const id = new URL(location.href).searchParams.get("id");
    activate(
      tabs.find((tab) => tab.dataset.laptopTab === id) || tabs[0],
      false,
    );
  });
}
