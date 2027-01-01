UPDATE listings
SET booking_mode = 'request'
WHERE booking_mode <> 'request';

ALTER TABLE listings
  MODIFY booking_mode ENUM('request') NOT NULL DEFAULT 'request';
