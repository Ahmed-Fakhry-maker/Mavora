import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

// Credentials stay in Node.js. This module must never be copied into dist/.
export function loadTechSpecsEnv() {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
}

export class TechSpecsError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "TechSpecsError";
    this.status = status;
  }
}

export function createTechSpecsClient({
  apiId = process.env.TECHSPECS_API_ID,
  apiKey = process.env.TECHSPECS_API_KEY,
  fetcher = fetch,
  timeout = 15000,
} = {}) {
  function validateListing({ category, page, size }) {
    if (!["", "Laptops", "Smartphones"].includes(category))
      throw new TechSpecsError("Category must be Laptops or Smartphones.");
    if (
      !Number.isInteger(page) ||
      page < 0 ||
      !Number.isInteger(size) ||
      size < 10 ||
      size > 20
    )
      throw new TechSpecsError("Invalid search page or result count (10–20).");
  }
  async function request(path, params) {
    if (!apiId?.trim() || !apiKey?.trim()) {
      throw new TechSpecsError(
        "Set both TECHSPECS_API_ID and TECHSPECS_API_KEY in .env.local. Find both in TechSpecs Profile → API Keys.",
      );
    }
    const url = new URL(`https://api.techspecs.io/v5/${path}`);
    url.search = new URLSearchParams(params).toString();
    let response;
    try {
      response = await fetcher(url, {
        headers: {
          accept: "application/json",
          "x-api-id": apiId.trim(),
          "x-api-key": apiKey.trim(),
        },
        signal: AbortSignal.timeout(timeout),
        redirect: "error",
      });
    } catch (error) {
      throw new TechSpecsError(
        ["TimeoutError", "AbortError"].includes(error.name)
          ? "TechSpecs request timed out."
          : "Could not connect to TechSpecs.",
      );
    }
    // Do not echo upstream error bodies: they can contain account information.
    if (!response.ok) {
      const message =
        {
          401: "TechSpecs rejected the API ID/key pair. Check both in your dashboard.",
          403: "Your TechSpecs account does not have access to this resource.",
          404: "TechSpecs could not find this product.",
          429: "TechSpecs request quota reached. Check your plan before retrying.",
        }[response.status] ||
        `TechSpecs request failed (HTTP ${response.status}).`;
      throw new TechSpecsError(message, response.status);
    }
    try {
      const data = await response.json();
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw new Error("Invalid response");
      if (data.status === "fail" || data.status === "error")
        throw new Error("API error");
      return data;
    } catch {
      throw new TechSpecsError(
        "TechSpecs returned an invalid product response.",
      );
    }
  }

  return {
    list({ category = "Laptops", page = 0, size = 20 } = {}) {
      validateListing({ category, page, size });
      return request("products/search/", {
        category,
        page,
        size,
        keepCasing: true,
      });
    },
    search({ query, category = "", page = 0, size = 10 }) {
      if (typeof query !== "string" || !query.trim() || query.length > 200)
        throw new TechSpecsError(
          "Provide a device name of up to 200 characters.",
        );
      if (!["", "Laptops", "Smartphones"].includes(category))
        throw new TechSpecsError("Category must be Laptops or Smartphones.");
      if (
        !Number.isInteger(page) ||
        page < 0 ||
        !Number.isInteger(size) ||
        size < 10 ||
        size > 20
      )
        throw new TechSpecsError(
          "Invalid search page or result count (10–20).",
        );
      return request("products/search", {
        query: query.trim(),
        category,
        page,
        size,
        keepCasing: true,
      });
    },
    details(productId) {
      if (
        typeof productId !== "string" ||
        !/^[a-zA-Z0-9-]{1,100}$/.test(productId)
      )
        throw new TechSpecsError("Invalid TechSpecs product ID.");
      return request(`products/${encodeURIComponent(productId)}`, {
        lang: "en",
        keepCasing: true,
      });
    },
  };
}
