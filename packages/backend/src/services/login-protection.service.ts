import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { Pool } from 'pg';
import { computeSha256 } from '@ipr/shared';
import type { EmailService } from './email.service.js';
import { logger } from '../config/logger.config.js';
import { parseCookies } from '../utils/cookie.util.js';

/** Wait after the 1st, 2nd, ... consecutive failed sign-in; the last value is the most anyone ever waits. */
export const LOGIN_DELAY_SECONDS = [1, 2, 4, 8, 16, 30] as const;
/** The account holder is warned by email when this many sign-ins in a row have failed. */
export const LOGIN_ALERT_AFTER_FAILURES = 5;

export const LOGIN_DEVICE_COOKIE_NAME = 'ipr_login_device';
export const LOGIN_DEVICE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

export function loginDelaySeconds(consecutiveFailures: number): number {
  if (consecutiveFailures < 1) return 0;
  return LOGIN_DELAY_SECONDS[Math.min(consecutiveFailures, LOGIN_DELAY_SECONDS.length) - 1];
}

export interface LoginClaim {
  /** Above zero: refuse without checking the password. */
  readonly waitSeconds: number;
  /** Consecutive failures, counting this attempt until it succeeds. */
  readonly failures: number;
}

export interface LoginThrottleStore {
  claim(bucket: string, account: string): Promise<LoginClaim>;
  /** bucket null clears every bucket of the account. */
  clear(bucket: string | null, account: string): Promise<void>;
  claimAlert(email: string, account: string): Promise<{ email: string; fullName: string } | null>;
  /** False once the password has changed since issuedAt, or the account is unknown or inactive. */
  isDeviceCurrent(email: string, issuedAt: Date): Promise<boolean>;
}

/** Production store (migration 036): survives restarts. */
export class DatabaseLoginThrottleStore implements LoginThrottleStore {
  constructor(private readonly pool: Pool) {}

  async claim(bucket: string, account: string): Promise<LoginClaim> {
    const result = await this.pool.query<{ out_wait_seconds: number; out_failures: number }>(
      'SELECT out_wait_seconds, out_failures FROM auth_internal.claim_login_attempt_v1($1::varchar, $2::varchar, $3::int[])',
      [bucket, account, [...LOGIN_DELAY_SECONDS]]
    );
    const row = result.rows[0];
    return { waitSeconds: row?.out_wait_seconds ?? 0, failures: row?.out_failures ?? 0 };
  }

  async clear(bucket: string | null, account: string): Promise<void> {
    await this.pool.query('SELECT auth_internal.clear_login_attempts_v1($1::varchar, $2::varchar)', [bucket, account]);
  }

  async claimAlert(email: string, account: string): Promise<{ email: string; fullName: string } | null> {
    const result = await this.pool.query<{ out_email: string; out_full_name: string }>(
      'SELECT out_email, out_full_name FROM auth_internal.claim_login_alert_v1($1::varchar, $2::varchar)',
      [email, account]
    );
    const row = result.rows[0];
    return row ? { email: row.out_email, fullName: row.out_full_name } : null;
  }

  async isDeviceCurrent(email: string, issuedAt: Date): Promise<boolean> {
    const result = await this.pool.query<{ current: boolean }>(
      'SELECT auth_internal.login_device_current_v1($1::varchar, $2::timestamptz) AS current',
      [email, issuedAt]
    );
    return result.rows[0]?.current === true;
  }
}

/** Same rules in memory, for automated tests only (like the in-memory file storage). */
export class InMemoryLoginThrottleStore implements LoginThrottleStore {
  private readonly buckets = new Map<string, { account: string; failures: number; blockedUntil: number; lastAt: number }>();
  private readonly alerts = new Map<string, number>();
  private readonly passwordChangedAt = new Map<string, number>();

  constructor(
    private readonly now: () => number = Date.now,
    /** Active accounts by email; only these are warned. */
    private readonly accounts: ReadonlyMap<string, string> = new Map()
  ) {}

  async claim(bucket: string, account: string): Promise<LoginClaim> {
    const now = this.now();
    let entry = this.buckets.get(bucket);
    if (!entry || now - entry.lastAt > 24 * 60 * 60 * 1000) entry = { account, failures: 0, blockedUntil: 0, lastAt: now };
    if (entry.blockedUntil > now) return { waitSeconds: Math.ceil((entry.blockedUntil - now) / 1000), failures: entry.failures };
    entry.failures += 1;
    entry.blockedUntil = now + loginDelaySeconds(entry.failures) * 1000;
    entry.lastAt = now;
    this.buckets.set(bucket, entry);
    return { waitSeconds: 0, failures: entry.failures };
  }

  async clear(bucket: string | null, account: string): Promise<void> {
    for (const [key, entry] of this.buckets) {
      if (entry.account === account && (bucket === null || key === bucket)) this.buckets.delete(key);
    }
  }

  async claimAlert(email: string, account: string): Promise<{ email: string; fullName: string } | null> {
    const fullName = this.accounts.get(email);
    const sentAt = this.alerts.get(account);
    if (fullName === undefined || (sentAt !== undefined && this.now() - sentAt < 24 * 60 * 60 * 1000)) return null;
    this.alerts.set(account, this.now());
    return { email, fullName };
  }

  /** Test hook: stands for a password change. */
  passwordChanged(email: string, at: number = this.now()): void {
    this.passwordChangedAt.set(email, at);
  }

  async isDeviceCurrent(email: string, issuedAt: Date): Promise<boolean> {
    return this.accounts.has(email) && (this.passwordChangedAt.get(email) ?? 0) <= issuedAt.getTime();
  }
}

export const loginAccountHash = (email: string): string => computeSha256(email.trim().toLowerCase());

// A key of its own, so nothing signed for CSRF can pass as a device cookie or the other way round.
const deviceSignature = (account: string, nonce: string, issuedAt: number, secret: string): string => {
  const key = crypto.createHmac('sha256', secret).update('ipr-login-device-key-v1').digest();
  return crypto.createHmac('sha256', key).update(`${account}:${nonce}:${issuedAt}`).digest('hex');
};

export interface LoginDevice {
  readonly nonce: string;
  readonly issuedAt: number;
}

/**
 * A browser that has signed in to this account before carries a signed cookie, and is counted on its own. So
 * someone guessing from elsewhere cannot keep the real owner waiting. Returns null unless the cookie is genuine,
 * belongs to this account and is less than 90 days old. The caller must also ask the store whether the password
 * has changed since.
 */
export function readLoginDevice(cookie: string | undefined, account: string, secret: string, now: number = Date.now()): LoginDevice | null {
  const [nonce, issued, signature, extra] = (cookie ?? '').split('.');
  if (extra !== undefined || !/^[a-f0-9]{32}$/.test(nonce ?? '') || !/^[0-9]{13}$/.test(issued ?? '') || !/^[a-f0-9]{64}$/.test(signature ?? '')) return null;
  const issuedAt = Number(issued);
  const expected = Buffer.from(deviceSignature(account, nonce, issuedAt, secret), 'hex');
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return null;
  return now - issuedAt > LOGIN_DEVICE_MAX_AGE_SECONDS * 1000 ? null : { nonce, issuedAt };
}

export function issueLoginDevice(
  account: string,
  secret: string,
  nonce: string = crypto.randomBytes(16).toString('hex'),
  now: number = Date.now()
): string {
  return `${nonce}.${now}.${deviceSignature(account, nonce, now, secret)}`;
}

/** Sets res.locals.loginDevice to the browser's id when its cookie is valid for the address being signed in to. */
export function createLoginDeviceMiddleware(store: LoginThrottleStore | undefined, secret: string, now: () => number = Date.now) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    res.locals.loginDevice = null;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const device = email
      ? readLoginDevice(parseCookies(req.headers.cookie)[LOGIN_DEVICE_COOKIE_NAME], loginAccountHash(email), secret, now())
      : null;
    if (device && store) {
      try {
        if (await store.isDeviceCurrent(email, new Date(device.issuedAt))) res.locals.loginDevice = device.nonce;
      } catch (err) {
        logger.error({ err }, 'Failed to check a sign-in device; treating the browser as new');
      }
    }
    next();
  };
}

export const loginBucket = (account: string, device: string | null): string =>
  device ? computeSha256(`${account}|${device}`) : account;

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Sends the warning if one is due. Never throws and never logs the address. */
export async function sendLoginAlert(
  store: LoginThrottleStore,
  emailService: EmailService | undefined,
  appBaseUrl: string,
  email: string,
  account: string,
  at: Date = new Date()
): Promise<void> {
  if (!emailService) return;
  try {
    const person = await store.claimAlert(email, account);
    if (!person) return;
    const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(at);
    const resetLink = `${appBaseUrl}/forgot-password`;
    const lines = [
      `Several unsuccessful sign-in attempts were made on your IPR Portal account around ${when} (India time).`,
      'If this was you, no action is needed: wait a few seconds and try again.',
      'If it was not you, your account has not been locked. Choose a new, strong password here:'
    ];
    await emailService.sendEmail(
      person.email,
      'Unsuccessful sign-in attempts on your Parul University IPR Portal account',
      `Hello ${person.fullName},\n\n${lines.join('\n\n')}\n${resetLink}`,
      `<p>Hello ${escapeHtml(person.fullName)},</p>${lines.map((l) => `<p>${l}</p>`).join('')}<p><a href="${resetLink}">Choose a new password</a></p>`
    );
  } catch (err) {
    logger.error({ err }, 'Failed to send the failed sign-in warning');
  }
}
