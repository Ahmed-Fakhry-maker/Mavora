import { loadCatalog } from "./reactbd.mjs";
const catalog = await loadCatalog();
console.log("ReactBD catalog loaded", catalog.index.size, "products");
console.table(
  catalog.categories
    .filter((c) => !c.parentId)
    .map(({ name, count }) => ({ department: name, products: count })),
);
