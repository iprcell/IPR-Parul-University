/**
 * Migration 036 against a real PostgreSQL. Skipped unless IPR_TEST_DATABASE_URL points at a THROWAWAY database
 * with all migrations applied, connecting as ipr_app. Never point it at a database you care about.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import pg from 'pg';
import { DatabaseLoginThrottleStore, loginAccountHash } from '../src/services/login-protection.service.js';

const url = process.env.IPR_TEST_DATABASE_URL;

describe.skipIf(!url)('migration 036 on PostgreSQL', () => {
  let pool: pg.Pool;
  const fresh = () => crypto.randomBytes(32).toString('hex');
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  beforeAll(() => { pool = new pg.Pool({ connectionString: url, max: 10 }); });
  afterAll(() => pool.end());

  it('counts, delays, and keeps its state for a new process', async () => {
    const id = fresh();
    expect(await new DatabaseLoginThrottleStore(pool).claim(id, id)).toEqual({ waitSeconds: 0, failures: 1 });
    // A new store (a restarted backend) still sees the delay.
    expect((await new DatabaseLoginThrottleStore(pool).claim(id, id)).waitSeconds).toBe(1);
    await sleep(1100);
    expect(await new DatabaseLoginThrottleStore(pool).claim(id, id)).toEqual({ waitSeconds: 0, failures: 2 });
    expect((await new DatabaseLoginThrottleStore(pool).claim(id, id)).waitSeconds).toBe(2);
  });

  it('lets only one of many simultaneous attempts through', async () => {
    const id = fresh();
    const store = new DatabaseLoginThrottleStore(pool);
    const results = await Promise.all(Array.from({ length: 10 }, () => store.claim(id, id)));
    expect(results.filter((r) => r.waitSeconds === 0)).toHaveLength(1);
  });

  it('clears one bucket, or every bucket of the account', async () => {
    const [account, device] = [fresh(), fresh()];
    const store = new DatabaseLoginThrottleStore(pool);
    await store.claim(account, account);
    await store.claim(device, account);
    await store.clear(device, account);
    expect((await store.claim(device, account)).waitSeconds).toBe(0);
    expect((await store.claim(account, account)).waitSeconds).toBeGreaterThan(0);
    await store.clear(null, account);
    expect((await store.claim(account, account)).waitSeconds).toBe(0);
  });

  it('warns an existing account once a day and nobody else', async () => {
    const store = new DatabaseLoginThrottleStore(pool);
    const email = process.env.IPR_TEST_ACCOUNT_EMAIL ?? 't.student@paruluniversity.ac.in';
    expect((await store.claimAlert(email, loginAccountHash(email)))?.email).toBe(email);
    expect(await store.claimAlert(email, loginAccountHash(email))).toBeNull();
    expect(await store.claimAlert('nobody@paruluniversity.ac.in', fresh())).toBeNull();
  });

  it('trusts a device only for an active account whose password has not changed since', async () => {
    const store = new DatabaseLoginThrottleStore(pool);
    const email = process.env.IPR_TEST_ACCOUNT_EMAIL ?? 't.student@paruluniversity.ac.in';
    expect(await store.isDeviceCurrent(email, new Date())).toBe(true);
    expect(await store.isDeviceCurrent(email, new Date('2000-01-01'))).toBe(false);
    expect(await store.isDeviceCurrent('nobody@paruluniversity.ac.in', new Date())).toBe(false);
  });

  it('the application role cannot read or change the tables directly', async () => {
    await expect(pool.query('SELECT * FROM auth_internal.login_throttle')).rejects.toThrow(/permission denied/);
    await expect(pool.query('DELETE FROM auth_internal.login_alerts')).rejects.toThrow(/permission denied/);
  });
});
