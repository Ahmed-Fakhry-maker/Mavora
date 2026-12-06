import { layout } from "../src/templates/components.mjs";
import { laptopPage, laptopSpecifications } from "../src/templates/laptops.mjs";
import { laptopCardImage } from "../src/templates/laptop-images.mjs";
import { normalizeDeviceSearch, filterDevicePrefixes } from "./live-devices.mjs";
import { TechSpecsError } from "./techspecs.mjs";

const text = (value) => (typeof value === "string" ? value.trim() : "");
export function normalizeLaptopListing(result) {
  if (!Array.isArray(result?.data))
    throw new TechSpecsError("Invalid laptop listing.");
  // The provider sometimes supplies an empty model name. Keep the real record
  // identifiable without inventing a model or dropping the entire result page.
  const normalized = normalizeDeviceSearch({
    ...result,
    data: result.data.map((item) => ({
      ...item,
      Product: item?.Product
        ? {
            ...item.Product,
            Model:
              text(item.Product.Model) ||
              `${text(item.Product.Brand) || "Laptop"} · model not provided`,
          }
        : undefined,
    })),
  });
  if (
    !Number.isInteger(result.total_pages) ||
    result.total_pages < 0 ||
    !Number.isInteger(result.page) ||
    result.page < 0 ||
    normalized.devices.some((item) => item.category !== "Laptops") ||
    new Set(normalized.devices.map((item) => item.id)).size !==
      normalized.devices.length
  )
    throw new TechSpecsError("Invalid laptop listing.");
  return { ...normalized, totalPages: Math.max(1, result.total_pages) };
}

export function normalizeFullLaptop(result, requestedId) {
  const data = result?.data;
  const product = data?.Product;
  if (
    result?.status !== "success" ||
    !product ||
    product.Category !== "Laptops" ||
    (data._id || product.english_id) !== requestedId
  )
    throw new TechSpecsError("Invalid laptop specification record.");
  function rows(value, path = []) {
    if (value && typeof value === "object" && Object.keys(value).length)
      return Object.entries(value).flatMap(([key, child]) =>
        rows(child, [
          ...path,
          Array.isArray(value) ? `Item ${Number(key) + 1}` : key,
        ]),
      );
    return [
      [
        path.join(" · ") || "Value",
        value === null ||
        value === undefined ||
        typeof value === "object" ||
        (typeof value === "string" && !value.trim())
          ? "Not provided"
          : typeof value === "boolean"
            ? value
              ? "Yes"
              : "No"
            : String(value),
      ],
    ];
  }
  const fallbackModel =
    text(product["Part Number"]) ||
    [text(product.Family), text(product["Model Name"])]
      .filter(Boolean)
      .join(" ");
  return {
    id: requestedId,
    name:
      text(product.Model) ||
      (fallbackModel
        ? [text(product.Brand), fallbackModel].filter(Boolean).join(" ")
        : "") ||
      `${text(product.Brand) || "Laptop"} · model not provided`,
    brand: text(product.Brand),
    version: text(product.Version) || text(product["Part Number"]),
    groups: Object.entries(data).map(([title, value]) => ({
      title:
        title === "No"
          ? "Not included"
          : title === "Metadata"
            ? "Source information"
            : title === "_id"
              ? "Record ID"
              : title,
      rows: rows(value),
    })),
  };
}

export function laptopError(error) {
  return error.status === 429
    ? "TechSpecs has reached its request limit. Retrieved tabs remain available; try the remaining tabs later."
    : error.status === 404
      ? "This laptop record is no longer available. Choose another configuration."
      : "We could not retrieve this data from TechSpecs. Please try again later.";
}

export function createLaptopPageHandler(client) {
  return async function handleLaptopPage(request, response) {
    const url = new URL(request.url, "http://localhost");
    const apiMatch = url.pathname.match(/^\/api\/laptops\/([^/]+)$/);
    if (!apiMatch && !["/browse", "/browse/", "/laptops", "/laptops/"].includes(url.pathname))
      return false;
    const query = url.searchParams.get("q") || "";
    const pageValue = url.searchParams.get("page") || "0";
    const page = Number(pageValue);
    const selectedId = apiMatch?.[1] || url.searchParams.get("id") || "";
    let status = 200,
      body,
      isJSON = Boolean(apiMatch);
    try {
      if (!["GET", "HEAD"].includes(request.method)) {
        status = 405;
        throw new Error("Use GET to retrieve laptop data.");
      }
      if (
        query.length > 200 ||
        !/^\d{1,5}$/.test(pageValue) ||
        (selectedId && !/^[a-f0-9]{24}$/.test(selectedId))
      ) {
        status = 400;
        throw new Error("Invalid laptop search or configuration link.");
      }
      if (request.method === "HEAD") body = "";
      else if (isJSON) {
        const device = normalizeFullLaptop(
          await client.details(selectedId),
          selectedId,
        );
        body = JSON.stringify({
          id: device.id,
          name: device.name,
          version: device.version,
          cardImage: laptopCardImage(device),
          html: laptopSpecifications(device),
        });
      } else {
        const raw = query.trim()
          ? await client.search({ query, category: "Laptops", page, size: 20 })
          : await client.list({ category: "Laptops", page, size: 20 });
        const results = filterDevicePrefixes(normalizeLaptopListing(raw), query);
        let device = null,
          detailError = "";
        if (selectedId) {
          try {
            device = normalizeFullLaptop(
              await client.details(selectedId),
              selectedId,
            );
            const existing = results.devices.find(
              (item) => item.id === selectedId,
            );
            if (existing)
              Object.assign(existing, {
                name: device.name,
                version: device.version,
              });
            else results.devices.unshift({ ...device, category: "Laptops" });
          } catch (error) {
            detailError = laptopError(error);
          }
        }
        body = laptopPage({
          query,
          page,
          results,
          selectedId: results.devices.some((item) => item.id === selectedId)
            ? selectedId
            : "",
          device,
          detailError,
        });
      }
    } catch (error) {
      status =
        status !== 200
          ? status
          : [429, 404].includes(error.status)
            ? error.status
            : 502;
      const message = [400, 405].includes(status)
        ? error.message
        : laptopError(error);
      body = isJSON
        ? JSON.stringify({ error: message })
        : laptopPage({ query, page, error: message });
    }
    response.writeHead(status, {
      "Content-Type": `${isJSON ? "application/json" : "text/html"}; charset=utf-8`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...(status === 405 ? { Allow: "GET, HEAD" } : {}),
    });
    response.end(
      request.method === "HEAD"
        ? ""
        : isJSON
          ? body
          : layout({
              title: url.pathname.startsWith("/browse") ? "Browse" : "Laptop configurations and full specifications",
              description:
                "Browse laptop configurations in tabs and retrieve their complete TechSpecs records on one page.",
              content: body,
              active: "laptops",
              pageClass: "live-device-page",
            }),
    );
    return true;
  };
}
