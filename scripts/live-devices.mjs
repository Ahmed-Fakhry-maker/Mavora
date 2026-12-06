import { layout } from "../src/templates/components.mjs";
import {
  deviceSearchPage,
  deviceDetailsPage,
} from "../src/templates/live-devices.mjs";
import { TechSpecsError } from "./techspecs.mjs";
import { matchesPrefix } from "../src/scripts/search.js";

export function filterDevicePrefixes(results, query) {
  if (!query.trim()) return results;
  return { ...results, prefixFiltered: true, devices: results.devices.filter(device => matchesPrefix(device, query)) };
}

const text = (value) => (typeof value === "string" ? value.trim() : "");
export function normalizeDeviceSearch(result) {
  if (
    result.status !== "success" ||
    !Array.isArray(result.data) ||
    !Number.isInteger(result.total_results) ||
    result.total_results < 0
  )
    throw new TechSpecsError("TechSpecs returned an invalid search response.");
  const devices = result.data.map(
    ({ Product: product, "Release Date": released }) => {
      if (
        !product ||
        !/^[a-f0-9]{24}$/.test(product.id) ||
        !text(product.Model) ||
        !["Laptops", "Smartphones"].includes(product.Category)
      )
        throw new TechSpecsError(
          "TechSpecs returned an invalid device record.",
        );
      return {
        id: product.id,
        name: text(product.Model),
        brand: text(product.Brand),
        category: product.Category,
        version: text(product.Version),
        releaseDate: text(released),
      };
    },
  );
  return {
    devices,
    total: result.total_results,
    hasNext:
      Number.isInteger(result.page) &&
      Number.isInteger(result.total_pages) &&
      result.page + 1 < result.total_pages,
  };
}

export function normalizeDeviceDetails(result, requestedId) {
  const data = result.data;
  const product = data?.Product;
  if (
    result.status !== "success" ||
    !text(product?.Model) ||
    (data._id || product.english_id) !== requestedId
  )
    throw new TechSpecsError(
      "TechSpecs returned an invalid specification record.",
    );
  const ignored = new Set([
    "_id",
    "english_id",
    "Metadata",
    "added_on",
    "Image",
    "Images",
  ]);
  const groups = [];
  let rowCount = 0;
  for (const [title, values] of Object.entries(data)) {
    if (
      ignored.has(title) ||
      !values ||
      typeof values !== "object" ||
      Array.isArray(values)
    )
      continue;
    const rows = [];
    function flatten(object, parents = [], depth = 0) {
      if (depth > 5 || rowCount > 1000) return;
      for (const [key, value] of Object.entries(object)) {
        if (["english_id", "Is Translated", "Thumbnail"].includes(key))
          continue;
        const path = [...parents, key];
        if (value && typeof value === "object" && !Array.isArray(value))
          flatten(value, path, depth + 1);
        else if (
          (typeof value === "string" && value.trim()) ||
          typeof value === "number" ||
          typeof value === "boolean"
        ) {
          rows.push([path.join(" · "), String(value)]);
          rowCount++;
        } else if (
          Array.isArray(value) &&
          value.every((item) => ["string", "number"].includes(typeof item)) &&
          value.length
        ) {
          rows.push([path.join(" · "), value.join(", ")]);
          rowCount++;
        }
      }
    }
    flatten(values);
    if (rows.length)
      groups.push({ title: title === "No" ? "Not included" : title, rows });
  }
  return {
    id: requestedId,
    name: text(product.Model),
    brand: text(product.Brand),
    category: text(product.Category),
    version: text(product.Version),
    groups,
  };
}

export function createDevicePageHandler(client) {
  return async function handleDevicePage(request, response) {
    const url = new URL(request.url, "http://localhost");
    if (!["/devices", "/devices/"].includes(url.pathname)) return false;
    const query = url.searchParams.get("q") || "";
    const category = url.searchParams.get("category") || "Laptops";
    const pageValue = url.searchParams.get("page") || "0";
    const page = Number(pageValue);
    const id = url.searchParams.get("id") || "";
    let status = 200;
    let content;
    let title = "Find real device specifications";
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        status = 405;
        throw new Error("Use the search form to find a device.");
      }
      if (
        !["Laptops", "Smartphones"].includes(category) ||
        query.length > 200 ||
        !/^\d{1,4}$/.test(pageValue) ||
        !Number.isInteger(page)
      ) {
        status = 400;
        throw new Error(
          "Choose a device type and enter a name of up to 200 characters.",
        );
      }
      // HEAD is metadata-only and must never consume provider quota.
      if (request.method === "HEAD") content = "";
      else if (id) {
        if (!/^[a-f0-9]{24}$/.test(id)) {
          status = 400;
          throw new Error(
            "This device link is invalid. Search by model name instead.",
          );
        }
        const device = normalizeDeviceDetails(await client.details(id), id);
        title = `${device.name} specifications`;
        content = deviceDetailsPage(device, { query, category, page });
      } else {
        const results = query.trim()
          ? filterDevicePrefixes(normalizeDeviceSearch(
              await client.search({ query, category, page }),
            ), query)
          : null;
        content = deviceSearchPage({ query, category, page, results });
      }
    } catch (error) {
      status =
        status !== 200
          ? status
          : error.status === 429
            ? 429
            : error.status === 404
              ? 404
              : 502;
      const message =
        status === 429
          ? "The device data service has reached its request limit. Try again later."
          : status === 404
            ? "This configuration is no longer available. Search by model name instead."
            : status === 400 || status === 405
              ? error.message
              : "We could not retrieve device data. Please try again later.";
      content = deviceSearchPage({ query, category, error: message });
    }
    response.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...(status === 405 ? { Allow: "GET, HEAD" } : {}),
    });
    response.end(
      request.method === "HEAD"
        ? ""
        : layout({
            title,
            description:
              "Find real laptop and phone configurations and read specifications from TechSpecs.",
            content,
            active: "devices",
            browseCategory: category === "Smartphones" ? "mobile-phones" : "laptops",
            pageClass: "live-device-page",
          }),
    );
    return true;
  };
}
