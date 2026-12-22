-- Shoppers can report a review, and moderators can hide it. A hidden review stays
-- in the table, visible only to its author and to moderators.
ALTER TABLE reviews
  ADD COLUMN hidden_at timestamptz,
  ADD COLUMN hidden_reason text,
  ADD CHECK ((hidden_at IS NULL) = (hidden_reason IS NULL));
CREATE INDEX reviews_hidden ON reviews (hidden_at) WHERE hidden_at IS NOT NULL;

-- One report per person and review. A decision resolves the open ones.
CREATE TABLE review_reports (
  review_id uuid NOT NULL REFERENCES reviews ON DELETE CASCADE,
  identity_id uuid NOT NULL REFERENCES identities ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz,
  PRIMARY KEY (review_id, identity_id)
);
CREATE INDEX review_reports_identity ON review_reports (identity_id);
CREATE INDEX review_reports_open ON review_reports (review_id) WHERE resolved_at IS NULL;

-- Every decision, kept for a year even when the review is deleted. It holds no
-- review text. author_id has no foreign key: checking one would lock the author's
-- row after the review's, the opposite of every other change. It only tells that a
-- new review of the same product comes from someone whose last one was hidden.
CREATE TABLE moderation_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id uuid NOT NULL,
  product_id text NOT NULL,
  author_id uuid NOT NULL,
  moderator_id uuid REFERENCES identities ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('hide', 'keep', 'restore')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 year'
);
CREATE INDEX moderation_decisions_author ON moderation_decisions (product_id, author_id, created_at DESC);
CREATE INDEX moderation_decisions_moderator ON moderation_decisions (moderator_id);
CREATE INDEX moderation_decisions_recent ON moderation_decisions (created_at DESC);
CREATE INDEX moderation_decisions_expires ON moderation_decisions (expires_at);
