import {
  CommerceError,
  collection,
  id,
  integer,
  review,
  text,
} from "./commerce-models.mjs";
export function reviewService(client) {
  return {
    async list(productId, page = 1) {
      return collection(
        await client.request(`/api/v1/products/${id(productId)}/reviews`, {
          query: { page: integer(page, "review page", 1, 10000), limit: 12 },
        }),
        review,
      );
    },
    async mutate(action, body, session) {
      const data =
        action === "review-delete"
          ? undefined
          : {
              review: text(body.review, "review", 2000),
              rating: integer(body.rating, "rating", 1, 5),
            };
      if (action === "review-add") {
        await client.request(`/api/v1/products/${id(body.productId)}/reviews`, {
          method: "POST",
          token: session.token,
          body: data,
        });
        return;
      }
      const path = `/api/v1/reviews/${id(body.reviewId)}`;
      const existing = review((await client.request(path)).data);
      if (existing.userId !== session.user.id)
        throw new CommerceError("You can only change your own reviews.", 403);
      if (existing.productId !== id(body.productId))
        throw new CommerceError(
          "This review belongs to a different product.",
          400,
        );
      await client.request(path, {
        method: action === "review-delete" ? "DELETE" : "PUT",
        token: session.token,
        body: data,
      });
    },
  };
}
