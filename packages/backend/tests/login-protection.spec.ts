import { describe, it, expect, beforeAll, vi } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import argon2 from 'argon2';
import type { Pool } from 'pg';
import type { Express } from 'express';
import { InMemoryNonceStore } from '@ipr/shared';
import { createApp } from '../src/app.js';
import type { BackendEnv } from '../src/config/env.config.js';
import {
  InMemoryLoginThrottleStore,
  LOGIN_DEVICE_COOKIE_NAME,
  loginAccountHash,
  loginBucket,
  loginDelaySeconds,
  issueLoginDevice,
  readLoginDevice,
  type LoginThrottleStore
} from '../src/services/login-protection.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'Correct-Passw0rd!';
const ANA = 'ana@paruluniversity.ac.in';
const BEN = 'ben@paruluniversity.ac.in';

const env = {
  NODE_ENV: 'test', PORT: 4000, CORS_ORIGIN: ORIGIN, LOG_LEVEL: 'silent',
  BFF_SHARED_SECRET: 'a'.repeat(64), CSRF_SECRET: 'b'.repeat(64),
  DB_HOST: 'localhost', DB_PORT: 5432, DB_NAME: 'x', DB_USER: 'x', DB_PASSWORD: 'x', DB_SSL: false,
  SMTP_HOST: 'localhost', SMTP_PORT: 587, SMTP_USER: 'mailer@paruluniversity.ac.in', SMTP_PASSWORD: 'x'
} as BackendEnv;

let hash: string;
beforeAll(async () => { hash = await argon2.hash(PASSWORD, { type: argon2.argon2id, memoryCost: 1024, timeCost: 2, parallelism: 1 }); });

function fakePool(): Pool {
  const users = new Map([[ANA, 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'], [BEN, 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22']]);
  return {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('get_login_credentials_v1')) {
        const id = users.get(String(params[0]));
        return { rows: id ? [{ user_id: id, email: params[0], full_name: 'Test Person', roles: ['Student'], account_status: 'ACTIVE', password_hash: hash }] : [] };
      }
      if (sql.includes('create_user_session_v1')) return { rows: [{ session_id: 'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380acc' }] };
      return { rows: [] };
    })
  } as unknown as Pool;
}

function setup(options: { loginRateLimitMax?: number; trustProxy?: string; store?: LoginThrottleStore } = {}) {
  const clock = { now: Date.parse('2026-12-16T10:00:00Z') };
  const sendEmail = vi.fn().mockResolvedValue(undefined);
  const store = options.store ?? new InMemoryLoginThrottleStore(() => clock.now, new Map([[ANA, 'Ana <b>'], [BEN, 'Ben']]));
  const app = createApp(env, {
    dbPool: fakePool(), emailService: { sendEmail } as never, nonceStore: new InMemoryNonceStore(),
    loginThrottle: store, loginRateLimitMax: options.loginRateLimitMax ?? 1000, trustProxy: options.trustProxy, csrfRateLimitMax: 10000
  });
  return { app, clock, sendEmail, store, wait: (seconds: number) => { clock.now += seconds * 1000; } };
}

async function signIn(app: Express, email: string, password: string, extra: { ip?: string; device?: string } = {}) {
  const csrf = await request(app).get('/api/v1/auth/csrf');
  const cookies = [String(csrf.headers['set-cookie']?.[0]).split(';')[0], extra.device].filter(Boolean).join('; ');
  const req = request(app).post('/api/v1/auth/login').set('Origin', ORIGIN).set('X-CSRF-Token', csrf.body.csrfToken).set('Cookie', cookies);
  if (extra.ip) req.set('X-Forwarded-For', extra.ip);
  return req.send({ email, password });
}

const deviceCookie = (res: request.Response): string =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${LOGIN_DEVICE_COOKIE_NAME}=`))!.split(';')[0];
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

/** n wrong passwords, each sent after the delay of the one before has passed. */
async function fail(t: ReturnType<typeof setup>, n: number, email = ANA, extra: { ip?: string; device?: string } = {}) {
  for (let i = 0; i < n; i++) {
    t.wait(30);
    expect((await signIn(t.app, email, 'wrong', extra)).status).toBe(401);
  }
}

describe('SEC-01 progressive sign-in protection', () => {
  it('delay schedule is 1, 2, 4, 8, 16 then 30 seconds at most', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 100].map(loginDelaySeconds)).toEqual([0, 1, 2, 4, 8, 16, 30, 30, 30]);
  });

  it('enforces each delay on consecutive wrong passwords, never longer than 30 seconds', async () => {
    const t = setup();
    for (const delay of [1, 2, 4, 8, 16, 30, 30, 30]) {
      expect((await signIn(t.app, ANA, 'wrong')).status).toBe(401);
      const early = await signIn(t.app, ANA, 'wrong');
      expect(early.status).toBe(429);
      expect(early.body.code).toBe('LOGIN_DELAYED');
      expect(early.headers['retry-after']).toBe(String(delay));
      t.wait(delay - 1);
      expect((await signIn(t.app, ANA, 'wrong')).status).toBe(429);
      t.wait(1);
    }
  });

  it('does not check the password during a delay, even a correct one', async () => {
    const t = setup();
    await signIn(t.app, ANA, 'wrong');
    expect((await signIn(t.app, ANA, PASSWORD)).status).toBe(429);
  });

  it('parallel guesses cannot all get through', async () => {
    const t = setup();
    const results = await Promise.all(Array.from({ length: 10 }, () => signIn(t.app, ANA, 'wrong')));
    expect(results.filter((r) => r.status === 401)).toHaveLength(1);
    expect(results.filter((r) => r.status === 429)).toHaveLength(9);
  });

  it('accepts the correct password after earlier failures, and success resets the delay', async () => {
    const t = setup();
    await fail(t, 7);
    t.wait(30);
    expect((await signIn(t.app, ANA, PASSWORD)).status).toBe(200);
    expect((await signIn(t.app, ANA, 'wrong')).status).toBe(401);
    expect((await signIn(t.app, ANA, 'wrong')).headers['retry-after']).toBe('1');
  });

  it('never locks an account: after very many failures the wait is still only 30 seconds', async () => {
    const t = setup();
    await fail(t, 50);
    t.wait(30);
    expect((await signIn(t.app, ANA, PASSWORD)).status).toBe(200);
  });

  it('forgets the count after a day of no attempts', async () => {
    const t = setup();
    await fail(t, 6);
    t.wait(25 * 60 * 60);
    await signIn(t.app, ANA, 'wrong');
    expect((await signIn(t.app, ANA, 'wrong')).headers['retry-after']).toBe('1');
  });

  it('follows the account across IP addresses, and is not bypassed by letter case or spaces', async () => {
    const t = setup({ trustProxy: 'loopback' });
    expect((await signIn(t.app, ANA, 'wrong', { ip: '203.0.113.1' })).status).toBe(401);
    expect((await signIn(t.app, ANA, 'wrong', { ip: '203.0.113.2' })).status).toBe(429);
    expect((await signIn(t.app, `  ${ANA.toUpperCase()} `, 'wrong', { ip: '203.0.113.3' })).status).toBe(429);
  });

  it('treats an unknown address the same way, so it does not reveal which accounts exist', async () => {
    const t = setup();
    const unknown = 'nobody@paruluniversity.ac.in';
    expect((await signIn(t.app, unknown, 'wrong')).status).toBe(401);
    expect((await signIn(t.app, unknown, 'wrong')).status).toBe(429);
  });

  it('one account being delayed does not delay another on the same IP', async () => {
    const t = setup();
    await signIn(t.app, ANA, 'wrong');
    expect((await signIn(t.app, BEN, PASSWORD)).status).toBe(200);
  });

  describe('a browser that signed in before is counted on its own', () => {
    it('is not held up by someone else guessing the password', async () => {
      const t = setup();
      const device = deviceCookie(await signIn(t.app, ANA, PASSWORD));
      await fail(t, 8);
      expect((await signIn(t.app, ANA, PASSWORD)).status).toBe(429); // unknown browser waits
      expect((await signIn(t.app, ANA, PASSWORD, { device })).status).toBe(200); // the owner's does not
      expect((await signIn(t.app, ANA, 'wrong')).status).toBe(429); // and the guesser's delay is not reset
    });

    it('still has its own growing delay', async () => {
      const t = setup();
      const device = deviceCookie(await signIn(t.app, ANA, PASSWORD));
      expect((await signIn(t.app, ANA, 'wrong', { device })).status).toBe(401);
      expect((await signIn(t.app, ANA, 'wrong', { device })).status).toBe(429);
    });

    it('stops being trusted once the password changes', async () => {
      const t = setup({ loginRateLimitMax: 3 });
      const device = deviceCookie(await signIn(t.app, ANA, PASSWORD));
      // Device cookies are stamped with the real clock, so the change is stamped after it.
      (t.store as InMemoryLoginThrottleStore).passwordChanged(ANA, Date.now() + 1000);
      await signIn(t.app, ANA, 'wrong');
      expect((await signIn(t.app, ANA, PASSWORD, { device })).body.code).toBe('LOGIN_DELAYED');
      await signIn(t.app, BEN, 'wrong');
      await signIn(t.app, 'x@paruluniversity.ac.in', 'wrong');
      expect((await signIn(t.app, ANA, PASSWORD, { device })).body.code).toBe('LOGIN_RATE_LIMIT_EXCEEDED');
    });

    it('expires on the server after 90 days, whatever the browser does with it', () => {
      const secret = 'b'.repeat(64);
      const account = loginAccountHash(ANA);
      const cookie = issueLoginDevice(account, secret, undefined, 1_800_000_000_000);
      expect(readLoginDevice(cookie, account, secret, 1_800_000_000_000 + 89 * 86_400_000)).not.toBeNull();
      expect(readLoginDevice(cookie, account, secret, 1_800_000_000_000 + 91 * 86_400_000)).toBeNull();
      const [nonce, , signature] = cookie.split('.');
      expect(readLoginDevice(`${nonce}.1900000000000.${signature}`, account, secret, 1_900_000_000_000)).toBeNull();
    });

    it('is not signed with the CSRF key itself, so a CSRF token cannot stand in for it', () => {
      const secret = 'b'.repeat(64);
      const account = loginAccountHash(ANA);
      const nonce = 'a'.repeat(32);
      const issued = Date.now();
      const forged = crypto.createHmac('sha256', secret).update(`${account}:${nonce}:${issued}`).digest('hex');
      expect(readLoginDevice(`${nonce}.${issued}.${forged}`, account, secret)).toBeNull();
    });

    it('cannot be forged, altered or used for another account', async () => {
      const secret = 'b'.repeat(64);
      const real = issueLoginDevice(loginAccountHash(ANA), secret);
      expect(readLoginDevice(real, loginAccountHash(ANA), secret)).not.toBeNull();
      expect(readLoginDevice(real, loginAccountHash(BEN), secret)).toBeNull();
      const [, issued, signature] = real.split('.');
      expect(readLoginDevice(`${'0'.repeat(32)}.${issued}.${signature}`, loginAccountHash(ANA), secret)).toBeNull();
      expect(readLoginDevice(`${real}.x`, loginAccountHash(ANA), secret)).toBeNull();
      expect(loginBucket(loginAccountHash(ANA), null)).toBe(loginAccountHash(ANA));
      const t = setup();
      await signIn(t.app, ANA, 'wrong');
      expect((await signIn(t.app, ANA, 'wrong', { device: `${LOGIN_DEVICE_COOKIE_NAME}=${'0'.repeat(32)}.1800000000000.${'0'.repeat(64)}` })).status).toBe(429);
    });

    it('sets an HttpOnly, SameSite cookie limited to the sign-in path', async () => {
      const t = setup();
      const res = await signIn(t.app, ANA, PASSWORD);
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(LOGIN_DEVICE_COOKIE_NAME));
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Path=/api/v1/auth');
    });
  });

  describe('per-IP limit on failed attempts', () => {
    const email = (i: number) => `user${i}@paruluniversity.ac.in`;

    it('allows 30 failures a minute across many accounts from one IP, then refuses', async () => {
      const t = setup({ loginRateLimitMax: 30 });
      for (let i = 0; i < 30; i++) expect((await signIn(t.app, email(i), 'wrong')).status).toBe(401);
      const res = await signIn(t.app, email(31), 'wrong');
      expect(res.status).toBe(429);
      expect(res.body.code).toBe('LOGIN_RATE_LIMIT_EXCEEDED');
      expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(60);
    });

    it('does not count successful sign-ins, so people sharing an address are not blocked', async () => {
      const t = setup({ loginRateLimitMax: 3 });
      for (let i = 0; i < 10; i++) expect((await signIn(t.app, i % 2 ? ANA : BEN, PASSWORD)).status).toBe(200);
    });

    it('lets a browser that signed in before through, but only for its own account', async () => {
      const t = setup({ loginRateLimitMax: 3 });
      const device = deviceCookie(await signIn(t.app, ANA, PASSWORD));
      for (let i = 0; i < 3; i++) await signIn(t.app, email(i), 'wrong');
      expect((await signIn(t.app, ANA, PASSWORD)).body.code).toBe('LOGIN_RATE_LIMIT_EXCEEDED');
      expect((await signIn(t.app, ANA, PASSWORD, { device })).status).toBe(200);
      expect((await signIn(t.app, BEN, PASSWORD, { device })).body.code).toBe('LOGIN_RATE_LIMIT_EXCEEDED');
      const forged = `${LOGIN_DEVICE_COOKIE_NAME}=${'0'.repeat(32)}.1800000000000.${'0'.repeat(64)}`;
      expect((await signIn(t.app, ANA, PASSWORD, { device: forged })).body.code).toBe('LOGIN_RATE_LIMIT_EXCEEDED');
    });

    it('behind the proxy, counts each client address separately', async () => {
      const t = setup({ loginRateLimitMax: 2, trustProxy: 'loopback' });
      for (let i = 0; i < 2; i++) await signIn(t.app, email(i), 'wrong', { ip: '203.0.113.1' });
      expect((await signIn(t.app, email(3), 'wrong', { ip: '203.0.113.1' })).status).toBe(429);
      expect((await signIn(t.app, email(4), 'wrong', { ip: '203.0.113.2' })).status).toBe(401);
    });

    it('cannot be bypassed with a forged X-Forwarded-For', async () => {
      const direct = setup({ loginRateLimitMax: 2 });
      for (let i = 0; i < 2; i++) await signIn(direct.app, email(i), 'wrong', { ip: `198.51.100.${i}` });
      expect((await signIn(direct.app, email(3), 'wrong', { ip: '198.51.100.9' })).status).toBe(429);

      // Even if a proxy appends to the header, only the address the proxy saw (the last one) is used.
      const proxied = setup({ loginRateLimitMax: 2, trustProxy: 'loopback' });
      for (let i = 0; i < 2; i++) await signIn(proxied.app, email(i), 'wrong', { ip: `198.51.100.${i}, 203.0.113.7` });
      expect((await signIn(proxied.app, email(3), 'wrong', { ip: '198.51.100.9, 203.0.113.7' })).status).toBe(429);
    });
  });

  describe('security email', () => {
    it('is sent once at the fifth consecutive failure, with the time and no secrets', async () => {
      const t = setup();
      await fail(t, 4);
      await flush();
      expect(t.sendEmail).not.toHaveBeenCalled();
      await fail(t, 1);
      await flush();
      expect(t.sendEmail).toHaveBeenCalledTimes(1);
      const [to, subject, text, html] = t.sendEmail.mock.calls[0];
      expect(to).toBe(ANA);
      expect(subject).toContain('Unsuccessful sign-in attempts');
      expect(text).toMatch(/around \d{1,2} [A-Za-z]{3} 202\d, \d{1,2}:\d{2}\s?(?:am|pm) \(India time\)/i);
      expect(text).toContain(`${ORIGIN}/forgot-password`);
      expect(`${text}${html}`).not.toContain('wrong');
      expect(`${text}${html}`).not.toContain(PASSWORD);
      expect(`${text}${html}`).not.toMatch(/[a-f0-9]{32}/);
      expect(html).toContain('Ana &lt;b&gt;');
    });

    it('is throttled to one a day, even after a successful sign-in in between', async () => {
      const t = setup();
      await fail(t, 20);
      t.wait(30);
      await signIn(t.app, ANA, PASSWORD);
      await fail(t, 6);
      await flush();
      expect(t.sendEmail).toHaveBeenCalledTimes(1);
      t.wait(24 * 60 * 60);
      await fail(t, 5);
      await flush();
      expect(t.sendEmail).toHaveBeenCalledTimes(2);
    });

    it('is not sent for an address without an account, and a mail failure does not change the reply', async () => {
      const t = setup();
      await fail(t, 8, 'nobody@paruluniversity.ac.in');
      await flush();
      expect(t.sendEmail).not.toHaveBeenCalled();
      t.sendEmail.mockRejectedValue(new Error('smtp down'));
      await fail(t, 6);
    });
  });
// Some tests make dozens of real password checks, which takes longer than the default limit on a busy machine.
}, 30_000);
