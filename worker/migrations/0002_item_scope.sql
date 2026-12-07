-- Item serials are namespaced by each player's 32-bit save seed; duplicate seeds across players must not collide.
ALTER TABLE items DROP CONSTRAINT IF EXISTS items_pkey;
ALTER TABLE items ADD PRIMARY KEY (player_id, id);
