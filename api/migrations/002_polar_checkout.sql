ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS polar_checkout_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS orders_polar_checkout_id_idx
  ON orders(polar_checkout_id)
  WHERE polar_checkout_id IS NOT NULL;
