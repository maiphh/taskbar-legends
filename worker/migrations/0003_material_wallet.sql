ALTER TABLE wallets DROP CONSTRAINT IF EXISTS wallets_currency_check;
ALTER TABLE wallets ADD CONSTRAINT wallets_currency_check CHECK (currency IN ('gold','tickets','eliteTickets','shards','tomes','acolyte1','acolyte2','acolyte3','acolyte4','acolyte5','acolyte6'));
INSERT INTO wallets(player_id,currency,balance)
SELECT s.player_id, v.currency, COALESCE((s.blob #>> v.path)::bigint, 0)
FROM saves s CROSS JOIN (VALUES
  ('tomes', ARRAY['materials','tomes']), ('acolyte1', ARRAY['materials','acolytes','1']),
  ('acolyte2', ARRAY['materials','acolytes','2']), ('acolyte3', ARRAY['materials','acolytes','3']),
  ('acolyte4', ARRAY['materials','acolytes','4']), ('acolyte5', ARRAY['materials','acolytes','5']),
  ('acolyte6', ARRAY['materials','acolytes','6'])
) AS v(currency,path)
ON CONFLICT (player_id,currency) DO NOTHING;
