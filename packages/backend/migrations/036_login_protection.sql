-- Migration 036: progressive delay after failed sign-ins, and a throttled security email.
--
-- State is kept here (not in memory) so it survives a backend restart. Only hashes are stored: a "bucket" is the
-- account, or the account on a browser that has signed in before. There is no lock: the longest wait is the last
-- entry of the delay list sent by the server (30 seconds). Unknown email addresses are counted the same way, so
-- the answer never shows whether an account exists. Safe to run again.

BEGIN;

CREATE TABLE IF NOT EXISTS auth_internal.login_throttle (
    bucket_hash VARCHAR(64) PRIMARY KEY CHECK (bucket_hash ~ '^[a-f0-9]{64}$'),
    account_hash VARCHAR(64) NOT NULL CHECK (account_hash ~ '^[a-f0-9]{64}$'),
    failures INTEGER NOT NULL DEFAULT 0,
    blocked_until TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_login_throttle_account ON auth_internal.login_throttle (account_hash);
CREATE INDEX IF NOT EXISTS idx_login_throttle_last ON auth_internal.login_throttle (last_attempt_at);

CREATE TABLE IF NOT EXISTS auth_internal.login_alerts (
    account_hash VARCHAR(64) PRIMARY KEY CHECK (account_hash ~ '^[a-f0-9]{64}$'),
    sent_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE auth_internal.login_throttle OWNER TO ipr_admin;
ALTER TABLE auth_internal.login_alerts OWNER TO ipr_admin;
REVOKE ALL ON auth_internal.login_throttle, auth_internal.login_alerts FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_internal.login_throttle TO ipr_definer;
GRANT SELECT, INSERT, UPDATE ON auth_internal.login_alerts TO ipr_definer;

GRANT CREATE ON SCHEMA auth_internal TO ipr_definer;

-- Call before checking a password. out_wait_seconds > 0: refuse without checking. Otherwise the attempt is counted
-- as failed at once (so parallel requests cannot all get through) and cleared again if the password is right.
CREATE OR REPLACE FUNCTION auth_internal.claim_login_attempt_v1(
    p_bucket VARCHAR,
    p_account VARCHAR,
    p_delays INTEGER[]
)
RETURNS TABLE(out_wait_seconds INTEGER, out_failures INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_row auth_internal.login_throttle%ROWTYPE;
    v_now TIMESTAMPTZ;
    v_failures INTEGER;
BEGIN
    -- A count is forgotten after a day without attempts.
    DELETE FROM auth_internal.login_throttle t
    WHERE t.last_attempt_at < clock_timestamp() - INTERVAL '24 hours';

    INSERT INTO auth_internal.login_throttle (bucket_hash, account_hash)
    VALUES (p_bucket, p_account)
    ON CONFLICT (bucket_hash) DO NOTHING;

    SELECT * INTO v_row FROM auth_internal.login_throttle t WHERE t.bucket_hash = p_bucket FOR UPDATE;
    v_now := clock_timestamp();

    IF v_row.blocked_until > v_now THEN
        RETURN QUERY SELECT ceil(extract(epoch FROM (v_row.blocked_until - v_now)))::INTEGER, v_row.failures;
        RETURN;
    END IF;

    v_failures := v_row.failures + 1;
    UPDATE auth_internal.login_throttle t
    SET failures = v_failures,
        blocked_until = v_now + make_interval(secs => p_delays[LEAST(v_failures, array_length(p_delays, 1))]),
        last_attempt_at = v_now
    WHERE t.bucket_hash = p_bucket;

    RETURN QUERY SELECT 0, v_failures;
END;
$$;

-- A right password clears one bucket; a password reset (p_bucket NULL) clears every bucket of the account.
CREATE OR REPLACE FUNCTION auth_internal.clear_login_attempts_v1(
    p_bucket VARCHAR,
    p_account VARCHAR
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
    DELETE FROM auth_internal.login_throttle t
    WHERE t.account_hash = p_account AND (p_bucket IS NULL OR t.bucket_hash = p_bucket);
$$;

-- Returns who to warn, at most once a day per account, or no row (unknown, inactive, or already warned).
CREATE OR REPLACE FUNCTION auth_internal.claim_login_alert_v1(
    p_email VARCHAR,
    p_account VARCHAR
)
RETURNS TABLE(out_email VARCHAR, out_full_name VARCHAR)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
DECLARE
    v_user RECORD;
BEGIN
    SELECT u.email, u.full_name INTO v_user
    FROM public.portal_users u
    WHERE lower(u.email) = lower(btrim(p_email)) AND u.status = 'ACTIVE';

    IF NOT FOUND THEN
        RETURN;
    END IF;

    INSERT INTO auth_internal.login_alerts AS a (account_hash, sent_at)
    VALUES (p_account, clock_timestamp())
    ON CONFLICT (account_hash) DO UPDATE SET sent_at = EXCLUDED.sent_at
    WHERE a.sent_at < clock_timestamp() - INTERVAL '24 hours';

    IF NOT FOUND THEN
        RETURN;
    END IF;

    RETURN QUERY SELECT v_user.email::VARCHAR, v_user.full_name::VARCHAR;
END;
$$;

-- A "browser that signed in before" stops counting as one once the password has changed or the account is inactive.
CREATE OR REPLACE FUNCTION auth_internal.login_device_current_v1(
    p_email VARCHAR,
    p_issued_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, auth_internal, public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.portal_users u
        JOIN auth_internal.user_credentials c ON c.user_id = u.id
        WHERE lower(u.email) = lower(btrim(p_email)) AND u.status = 'ACTIVE'
          AND c.password_changed_at <= p_issued_at
    );
$$;
ALTER FUNCTION auth_internal.login_device_current_v1(VARCHAR, TIMESTAMPTZ) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION auth_internal.login_device_current_v1(VARCHAR, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.login_device_current_v1(VARCHAR, TIMESTAMPTZ) TO ipr_app;

ALTER FUNCTION auth_internal.claim_login_attempt_v1(VARCHAR, VARCHAR, INTEGER[]) OWNER TO ipr_definer;
ALTER FUNCTION auth_internal.clear_login_attempts_v1(VARCHAR, VARCHAR) OWNER TO ipr_definer;
ALTER FUNCTION auth_internal.claim_login_alert_v1(VARCHAR, VARCHAR) OWNER TO ipr_definer;
REVOKE ALL ON FUNCTION auth_internal.claim_login_attempt_v1(VARCHAR, VARCHAR, INTEGER[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_internal.clear_login_attempts_v1(VARCHAR, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_internal.claim_login_alert_v1(VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_internal.claim_login_attempt_v1(VARCHAR, VARCHAR, INTEGER[]) TO ipr_app;
GRANT EXECUTE ON FUNCTION auth_internal.clear_login_attempts_v1(VARCHAR, VARCHAR) TO ipr_app;
GRANT EXECUTE ON FUNCTION auth_internal.claim_login_alert_v1(VARCHAR, VARCHAR) TO ipr_app;

REVOKE CREATE ON SCHEMA auth_internal FROM ipr_definer;

COMMIT;
