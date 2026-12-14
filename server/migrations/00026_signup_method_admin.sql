-- +goose Up
-- Users created by a project owner from the dashboard are recorded as 'admin'.
ALTER TABLE tenant_users
    DROP CONSTRAINT IF EXISTS tenant_users_signup_method_check;

ALTER TABLE tenant_users
    ADD CONSTRAINT tenant_users_signup_method_check
    CHECK (signup_method IS NULL OR signup_method IN ('email', 'username', 'phone', 'otp', 'admin', 'google', 'github', 'facebook', 'x'));

-- +goose Down
UPDATE tenant_users SET signup_method = 'email' WHERE signup_method = 'admin';

ALTER TABLE tenant_users
    DROP CONSTRAINT IF EXISTS tenant_users_signup_method_check;

ALTER TABLE tenant_users
    ADD CONSTRAINT tenant_users_signup_method_check
    CHECK (signup_method IS NULL OR signup_method IN ('email', 'username', 'phone', 'otp', 'google', 'github', 'facebook', 'x'));
