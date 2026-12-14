import AxeBuilder from "@axe-core/playwright";

// Run every default rule. Filtering by WCAG tag silently skips rules such as
// label-content-name-mismatch, which is tagged wcag21a.
export async function scan(page, include) {
  const builder = new AxeBuilder({ page });
  if (include) builder.include(include);
  const { violations } = await builder.analyze();
  return violations.map(({ id, nodes }) => ({
    id,
    targets: nodes.map((node) => node.target.join(" ")),
  }));
}
