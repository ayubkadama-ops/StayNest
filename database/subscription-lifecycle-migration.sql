ALTER TABLE professional_subscriptions
  ADD COLUMN subscription_status ENUM('pending','active','grace','expired','cancelled') NULL
  AFTER status;

ALTER TABLE professional_subscriptions
  ADD COLUMN source ENUM('payment','admin','trial') NULL
  AFTER subscription_status;

ALTER TABLE payments
  ADD COLUMN payment_reference VARCHAR(190) NULL
  AFTER provider_reference;

UPDATE professional_subscriptions
SET subscription_status=CASE status
  WHEN 'pending_payment' THEN 'pending'
  WHEN 'active' THEN 'active'
  WHEN 'expired' THEN 'expired'
  WHEN 'cancelled' THEN 'cancelled'
  ELSE NULL
END
WHERE subscription_status IS NULL;

UPDATE professional_subscriptions ps
SET source='payment'
WHERE source IS NULL
  AND EXISTS (
    SELECT 1
    FROM payments p
    WHERE p.subscription_id=ps.id
      AND p.purpose='subscription'
  );

CREATE INDEX idx_professional_subscription_lifecycle
  ON professional_subscriptions (user_id,audience,subscription_status,expires_at);

CREATE UNIQUE INDEX uq_payments_payment_reference
  ON payments (payment_reference);
