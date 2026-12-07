-- Level Up + Evolve (balance 1.17.0): Merge Acolytes become Rations; stars/Anoint/Essence are gone.
-- Conversion matches the client save migration: each 1-2 star Acolyte -> 2 Basic, 3-4 star -> 1 Fine, 5-6 star -> 1 Rich.
-- Per-hero evolve rank and Stones live in the save blob's roster (server-owned fields; see docs/online.md).
-- Old blobs (roster with stars) are upgraded by the Worker on load with the same migrateProgression() the client uses.
ALTER TABLE wallets DROP CONSTRAINT IF EXISTS wallets_currency_check;
INSERT INTO wallets(player_id,currency,balance)
SELECT p.player_id, v.currency, v.amount
FROM (
  SELECT player_id,
    2 * COALESCE(SUM(balance) FILTER (WHERE currency IN ('acolyte1','acolyte2')), 0) AS basic,
    COALESCE(SUM(balance) FILTER (WHERE currency IN ('acolyte3','acolyte4')), 0) AS fine,
    COALESCE(SUM(balance) FILTER (WHERE currency IN ('acolyte5','acolyte6')), 0) AS rich
  FROM wallets GROUP BY player_id
) AS p
CROSS JOIN LATERAL (VALUES ('ration_basic', p.basic), ('ration_fine', p.fine), ('ration_rich', p.rich)) AS v(currency, amount)
ON CONFLICT (player_id,currency) DO NOTHING;
INSERT INTO wallet_ledger(player_id,currency,delta,balance_after,reason,idem_key)
SELECT player_id, currency, balance, balance, 'migration-0004', 'migration-0004'
FROM wallets WHERE currency IN ('ration_basic','ration_fine','ration_rich') AND balance > 0
ON CONFLICT (player_id,idem_key,currency) DO NOTHING;
INSERT INTO wallet_ledger(player_id,currency,delta,balance_after,reason,idem_key)
SELECT player_id, currency, -balance, 0, 'migration-0004', 'migration-0004'
FROM wallets WHERE currency LIKE 'acolyte%' AND balance > 0
ON CONFLICT (player_id,idem_key,currency) DO NOTHING;
DELETE FROM wallets WHERE currency LIKE 'acolyte%';
ALTER TABLE wallets ADD CONSTRAINT wallets_currency_check CHECK (currency IN ('gold','tickets','eliteTickets','shards','tomes','ration_basic','ration_fine','ration_rich'));
ALTER TABLE saves ALTER COLUMN format SET DEFAULT 'game-state-v4';
