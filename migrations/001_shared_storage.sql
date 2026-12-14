-- Accounts. Firebase keeps the credentials; this is the shopper's Mavora record.
CREATE TABLE identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL,
  uid text NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  -- Sessions remember this value, so increasing it signs out every device.
  auth_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE (project_id, uid)
);
CREATE INDEX identities_expires ON identities (expires_at);

-- Only a SHA-256 hash of the cookie is stored, so a copy of this table signs nobody in.
CREATE TABLE sessions (
  id_hash bytea PRIMARY KEY CHECK (octet_length(id_hash) = 32),
  identity_id uuid REFERENCES identities ON DELETE CASCADE,
  auth_version integer,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK ((identity_id IS NULL) = (auth_version IS NULL))
);
CREATE INDEX sessions_expires ON sessions (expires_at);
CREATE INDEX sessions_identity ON sessions (identity_id);
CREATE INDEX sessions_guests ON sessions (created_at) WHERE identity_id IS NULL;

-- A guest's cart belongs to the session; a shopper's belongs to the identity.
CREATE TABLE carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_hash bytea UNIQUE REFERENCES sessions ON DELETE CASCADE,
  identity_id uuid UNIQUE REFERENCES identities ON DELETE CASCADE,
  undo jsonb,
  CHECK (num_nonnulls(session_hash, identity_id) = 1)
);
CREATE TABLE cart_items (
  cart_id uuid NOT NULL REFERENCES carts ON DELETE CASCADE,
  product_id text NOT NULL,
  size text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  position integer NOT NULL,
  PRIMARY KEY (cart_id, product_id, size)
);
CREATE TABLE saved_items (
  cart_id uuid NOT NULL REFERENCES carts ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('saved', 'compared', 'recent')),
  product_id text NOT NULL,
  position integer NOT NULL,
  PRIMARY KEY (cart_id, kind, product_id)
);
CREATE TABLE demo_orders (
  id uuid PRIMARY KEY,
  cart_id uuid NOT NULL REFERENCES carts ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  currency text NOT NULL,
  total numeric(14, 2) NOT NULL CHECK (total >= 0),
  items json NOT NULL
);
CREATE INDEX demo_orders_cart ON demo_orders (cart_id, created_at DESC);

CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id text NOT NULL,
  identity_id uuid NOT NULL REFERENCES identities ON DELETE CASCADE,
  author_name text NOT NULL,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz,
  expires_at timestamptz NOT NULL,
  UNIQUE (product_id, identity_id)
);
CREATE INDEX reviews_identity ON reviews (identity_id);
CREATE INDEX reviews_expires ON reviews (expires_at);
CREATE TABLE review_votes (
  review_id uuid NOT NULL REFERENCES reviews ON DELETE CASCADE,
  identity_id uuid NOT NULL REFERENCES identities ON DELETE CASCADE,
  PRIMARY KEY (review_id, identity_id)
);
CREATE INDEX review_votes_identity ON review_votes (identity_id);

CREATE TABLE rate_limits (
  key_hash bytea PRIMARY KEY,
  count integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX rate_limits_expires ON rate_limits (expires_at);

-- The last complete supplier catalog, shared so every server shows the same prices.
CREATE TABLE catalog_cache (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  data json,
  refreshed_at timestamptz,
  claimed_until timestamptz
);
INSERT INTO catalog_cache DEFAULT VALUES;
