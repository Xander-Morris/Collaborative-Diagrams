-- Where each sign up came from, to limit how many emails one visitor can cause. Empty for older rows.
ALTER TABLE pending_sign_up ADD COLUMN network_address text;

CREATE INDEX pending_sign_up_network_address_idx ON pending_sign_up (network_address);
