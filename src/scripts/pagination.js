import { stateURL } from "./search.js";

const escape = value => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function paginationLinks(result, state, route) {
  if (result.totalPages <= 1) return "";
  const link = (page, label, extra = "") => `<a href="${escape(stateURL({ ...state, page: page > 1 ? String(page) : "" }, route))}" data-catalog-page="${page}" ${extra}>${label}</a>`;
  const numbers = Array.from({ length: result.totalPages }, (_, index) => index + 1)
    .filter(page => page === 1 || page === result.totalPages || Math.abs(page - result.page) <= 1);
  return `${result.page > 1 ? link(result.page - 1, "Previous", 'rel="prev"') : '<span aria-disabled="true">Previous</span>'}<div class="pagination-numbers">${numbers.map((page, index) => `${index && page - numbers[index - 1] > 1 ? '<span class="pagination-gap" aria-hidden="true">…</span>' : ""}${link(page, page, `aria-label="Page ${page}"${page === result.page ? ' aria-current="page"' : ""}`)}`).join("")}</div>${result.page < result.totalPages ? link(result.page + 1, "Next", 'rel="next"') : '<span aria-disabled="true">Next</span>'}`;
}
