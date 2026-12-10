import { CommerceError } from "./commerce-models.mjs";
export { CommerceError };
export const ROUTE_ORIGIN = "https://ecommerce.routemisr.com";
export function createRouteClient({
  fetchImpl = fetch,
  baseURL = process.env.ROUTE_API_BASE_URL || ROUTE_ORIGIN,
  timeout = 10000,
} = {}) {
  if (baseURL !== ROUTE_ORIGIN)
    throw new Error(
      "ROUTE_API_BASE_URL must be the approved Route HTTPS origin.",
    );
  return {
    async request(path, { method = "GET", body, token, query } = {}) {
      if (!/^\/api\/v[12]\/[a-zA-Z\d/-]+$/.test(path))
        throw new CommerceError("Unsupported provider endpoint.");
      const url = new URL(path, baseURL);
      if (query) url.search = new URLSearchParams(query).toString();
      const headers = { Accept: "application/json" };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (token) {
        headers.token = token;
        // The v2 add example additionally specifies bearer auth. Never send tokens on public reads.
        if (method === "POST" && path === "/api/v2/cart")
          headers.Authorization = `Bearer ${token}`;
      }
      let response;
      try {
        response = await fetchImpl(url, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(timeout),
        });
      } catch {
        throw new CommerceError(
          method === "GET"
            ? "The shop provider is unavailable. Please try again later."
            : "The provider did not confirm this change. Check the current state before trying again.",
          503,
          method === "GET" ? "provider_unavailable" : "unknown_outcome",
        );
      }
      let value;
      try {
        value = await response.json();
      } catch {
        throw new CommerceError(
          "The shop received an unreadable provider response.",
          502,
          method === "GET" ? "invalid_response" : "unknown_outcome",
        );
      }
      if (!response.ok) {
        const status = [400, 401, 403, 404, 409, 422, 429].includes(
          response.status,
        )
          ? response.status
          : 502;
        // Provider messages may echo passwords, addresses or payment URLs. Use our own vocabulary.
        const messages = {
          400: "The provider rejected these details. Check the form and try again.",
          401: "Your session has expired or the sign-in details are incorrect.",
          403: "The provider did not permit this action.",
          404: "This item is no longer available.",
          409: "This change conflicts with the current provider state.",
          422: "Check the submitted details.",
          429: "Too many requests. Please wait before trying again.",
        };
        throw new CommerceError(
          messages[status] ||
            "The shop provider could not complete the request.",
          status,
          status === 401
            ? "unauthorized"
            : method !== "GET" && status === 502
              ? "unknown_outcome"
              : "provider_error",
        );
      }
      if (!value || typeof value !== "object")
        throw new CommerceError(
          "Unsupported provider response.",
          502,
          method === "GET" ? "invalid_response" : "unknown_outcome",
        );
      return value;
    },
  };
}
