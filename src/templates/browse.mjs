// Route tabs remain links so categories and sections work without JavaScript.
export function browseNavigation(category = "laptops", section = "configurations") {
  const phones = category === "mobile-phones";
  const current = (selected) => selected ? ' aria-current="page"' : "";
  const sections = phones
    ? [
        ["collection", "/browse/mobile-phones/", "All phones"],
        ["specifications", "/devices/?category=Smartphones", "Specifications"],
        ["compare", "/browse/mobile-phones/compare/", "Compare phones"],
      ]
    : [
        ["configurations", "/browse/", "All laptops"],
        ["sample", "/sample-laptops/", "Sample collection"],
        ["specifications", "/devices/?category=Laptops", "Specifications"],
        ["compare", "/compare/", "Compare laptops"],
        ["guides", "/guides/", "Buying guides"],
      ];
  return `<div class="browse-navigation" data-browse-category="${phones ? "mobile-phones" : "laptops"}"><div class="wrap">
    <a class="browse-label" href="/browse/">Browse</a>
    <nav class="browse-categories" aria-label="Browse categories"><a href="/browse/"${current(!phones)}>Laptops</a><a href="/browse/mobile-phones/"${current(phones)}>Mobile phones</a></nav>
    <nav class="browse-sections" aria-label="${phones ? "Mobile phone" : "Laptop"} pages">${sections.map(([key, href, label]) => `<a href="${href}"${current(section === key)}>${label}</a>`).join("")}</nav>
  </div></div>`;
}
