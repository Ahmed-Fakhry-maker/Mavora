// Route tabs remain links so categories and sections work without JavaScript.
export function browseNavigation(category = "laptops", section = "") {
  const phones = category === "mobile-phones";
  const current = (selected) => selected ? ' aria-current="page"' : "";
  const sections = [
        ["configurations", "/browse/", "All laptops"],
        ["sample", "/sample-laptops/", "Sample collection"],
        ["collection", "/browse/mobile-phones/", "All phones"],
        ["specifications", "/devices/", "Specifications"],
        ["compare", "/compare/", "Compare devices"],
        ["guides", "/guides/", "Buying guides"],
      ];
  return `<div class="browse-navigation" data-browse-category="${phones ? "mobile-phones" : "laptops"}"><div class="wrap">
    <div class="browse-top"><a class="browse-label" href="/browse/">Browse</a>
      <div class="site-search" data-site-search>
        <form action="/search/" method="get" role="search" aria-label="All devices"><label for="site-query">Search all devices</label><div class="site-search-controls"><input id="site-query" name="q" type="search" maxlength="200" placeholder="Start typing a brand or model" autocomplete="off" aria-describedby="site-search-hint"><button class="button button-small" type="submit">Search</button></div><p id="site-search-hint">Search the sample laptops and phones by name or brand.</p></form>
        <section class="site-search-results" aria-label="Matching devices" hidden><p data-search-status role="status" aria-live="polite"></p><ul></ul><a class="text-link" data-search-all href="/search/">View all matching devices</a></section>
      </div>
    </div>
    <nav class="browse-categories" aria-label="Browse categories"><a href="/browse/"${current(Boolean(section) && !phones)}>Laptops</a><a href="/browse/mobile-phones/"${current(Boolean(section) && phones)}>Mobile phones</a></nav>
    <nav class="browse-sections" aria-label="Browse pages">${sections.map(([key, href, label]) => `<a href="${href}"${current(section === key)}>${label}</a>`).join("")}</nav>
  </div></div>`;
}
