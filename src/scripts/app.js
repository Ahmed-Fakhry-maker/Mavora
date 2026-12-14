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
// The letters greet on interaction independently of the rotating M.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const brandAnimations = new Set();
for (const brand of document.querySelectorAll(".brand")) {
  let hovered = false;
  brand.addEventListener("pointerenter", () => {
    hovered = true;
    if (!reducedMotion.matches) brand.classList.add("is-spinning");
  });
  brand.addEventListener("pointerleave", () => { hovered = false; });
  // Finish the current turn at its original speed before resting upright.
  brand.querySelector(".brand-mark svg")?.addEventListener("animationiteration", (event) => {
    if (event.animationName === "brand-spin" && !hovered) brand.classList.remove("is-spinning");
  });
  const greet = () => {
    const letters = brand.querySelectorAll(".brand-letter, .brand-period");
    if (reducedMotion.matches || [...letters].some(letter => letter.getAnimations().some(animation => animation.playState === "running"))) return;
    for (const [index, letter] of [...letters].entries()) {
      const animation = letter.animate(
        [{ transform: "translateY(0)" }, { transform: "translateY(-4px)", offset: .4 }, { transform: "translateY(0)" }],
        { duration: 450, delay: index * 45, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
      brandAnimations.add(animation);
      animation.finished.then(() => brandAnimations.delete(animation), () => brandAnimations.delete(animation));
    }
  };
  brand.addEventListener("pointerenter", greet);
  brand.addEventListener("focus", greet);
}
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches) {
    for (const animation of brandAnimations) animation.cancel();
    brandAnimations.clear();
    for (const brand of document.querySelectorAll(".brand")) brand.classList.remove("is-spinning");
  }
});
const themeButton = $(".theme-toggle");
themeButton.hidden = false;
function themeLabel() {
  const dark = document.documentElement.dataset.theme === "dark";
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    "content", getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(),
  );
  themeButton.setAttribute(
    "aria-label",
    `Switch to ${dark ? "light" : "dark"} theme`,
  );
  themeButton.setAttribute("aria-pressed", String(dark));
}
// Text colors change at once while some backgrounds fade, which briefly makes
// text unreadable. Switch everything together instead.
function setTheme(theme) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  root.dataset.theme = theme;
  void root.offsetWidth;
  requestAnimationFrame(() => root.classList.remove("theme-switching"));
}
themeLabel();
themeButton.addEventListener("click", () => {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(next);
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
      setTheme(event.matches ? "dark" : "light");
      themeLabel();
    }
  },
);
