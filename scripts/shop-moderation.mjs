import { profileRequired } from "./shoppers.mjs";
import { log } from "./log.mjs";
import { moderatorCheck, moderatorOnly } from "./moderation.mjs";
import { moderationPage } from "../src/templates/moderation.mjs";

// The moderators' page and its decisions. `req` is one request's state. Who may
// moderate is a server setting, so nothing in the shop can grant it.
export const moderationPath = "/account/moderation/";
export function reviewModeration({ store, catalog, config }) {
  const allowed = moderatorCheck(config.moderators);
  function requireModerator(session) {
    if (!session.shopper) throw profileRequired();
    if (!allowed(session)) throw moderatorOnly();
  }
  return {
    // For the link on a moderator's profile page; null for everyone else.
    waiting: async (session) => allowed(session) ? (await store.reviewQueue()).waiting : null,
    async render(req) {
      requireModerator(req.session);
      const { index } = catalog.read();
      req.html(200, moderationPage({
        session: req.session, queue: await store.reviewQueue(), titleOf: (id) => index.get(id)?.title,
      }), "Review moderation");
    },
    async act(req, action, body) {
      requireModerator(req.session);
      const decision = action.slice("moderate-".length);
      req.session = await store.moderate(req.sid, decision, body, allowed);
      log("info", "A review was moderated.", { action: decision, productId: body.productId, reviewId: body.reviewId, reason: body.reason });
      return moderationPath;
    },
  };
}
