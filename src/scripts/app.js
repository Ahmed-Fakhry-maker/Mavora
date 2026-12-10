function openHelpAnswer(hash) {
  const answer = document.getElementById(hash.slice(1));
  if (answer?.matches("details.help-answer")) answer.open = true;
}
openHelpAnswer(location.hash);
window.addEventListener("hashchange", () => openHelpAnswer(location.hash));
for (const link of document.querySelectorAll('.information-nav a[href^="#"]')) {
  link.addEventListener("click", () => openHelpAnswer(link.hash));
}

const $ = (selector) => document.querySelector(selector);
const themeButton = $(".theme-toggle");
themeButton.hidden = false;
function themeLabel() {
  const dark = document.documentElement.dataset.theme === "dark";
  themeButton.setAttribute(
    "aria-label",
    `Switch to ${dark ? "light" : "dark"} theme`,
  );
  themeButton.setAttribute("aria-pressed", String(dark));
}
themeLabel();
themeButton.addEventListener("click", () => {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("mavora-theme", next);
  } catch {
    /* Theme still works without storage. */
  }
  themeLabel();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener(
  "change",
  (event) => {
    let saved;
    try {
      saved = localStorage.getItem("mavora-theme");
    } catch {
      /* Use system preference. */
    }
    if (!saved) {
      document.documentElement.dataset.theme = event.matches ? "dark" : "light";
      themeLabel();
    }
  },
);
