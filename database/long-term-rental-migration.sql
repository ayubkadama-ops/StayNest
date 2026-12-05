ALTER TABLE bookings
  MODIFY COLUMN booking_kind ENUM('stay','viewing','venue','rental') NOT NULL DEFAULT 'stay';

ALTER TABLE bookings ADD COLUMN rental_period ENUM('monthly','yearly') NULL;

ALTER TABLE bookings ADD COLUMN rental_periods SMALLINT UNSIGNED NULL;

ALTER TABLE bookings ADD COLUMN rental_rate DECIMAL(12,2) NULL;
