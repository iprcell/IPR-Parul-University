import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Pool } from 'pg';
import type { Response } from 'express';
import { OutboxWorker } from '../src/services/outbox-worker.js';
import { renderEmailTemplate, UnknownEmailTemplateError } from '../src/services/email-templates.js';
import { RealtimeHub } from '../src/services/realtime.service.js';
import { resolveAppBaseUrl } from '../src/config/env.config.js';

const BASE = 'http://localhost:3000';
const silent = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

const task = (over: Record<string, unknown> = {}) => ({
  out_task_id: '11111111-1111-4111-8111-111111111111',
  out_task_type: 'SEND_EMAIL',
  out_lease_token: '22222222-2222-4222-8222-222222222222',
  out_retry_count: 0,
  out_payload: {
    to: 'student@paruluniversity.ac.in',
    template: 'STAGE_CHANGED',
    data: { title: 'Smart Irrigation', trackingNumber: 'IPR-202612001-AAA', stage: 'DRAFTING', stageLabel: 'Drafting', closed: false, link: '/student/tracking?tracking=IPR-202612001-AAA' }
  },
  ...over
});

describe('email templates', () => {
  it('renders the stage-change email with the stage name and a link', () => {
    const mail = renderEmailTemplate('STAGE_CHANGED', task().out_payload.data, BASE);
    expect(mail.subject).toBe('Your project has reached Drafting (IPR-202612001-AAA)');
    expect(mail.text).toContain('Your project has reached the Drafting stage.');
    expect(mail.text).toContain('Smart Irrigation');
    expect(mail.text).toContain(`${BASE}/student/tracking?tracking=IPR-202612001-AAA`);
    expect(mail.text).toContain('IPR Cell, Parul University');
  });

  it('says so when the case was closed', () => {
    const mail = renderEmailTemplate('STAGE_CHANGED', { title: 'X', trackingNumber: 'IPR-1', stage: 'REJECTED', stageLabel: 'Rejected', closed: true }, BASE);
    expect(mail.subject).toBe('Patent case IPR-1 closed as Rejected');
    expect(mail.text).toContain('Your patent case was closed as Rejected.');
  });

  it('renders the submission confirmation', () => {
    const mail = renderEmailTemplate('DISCLOSURE_SUBMITTED', { title: 'Smart Irrigation', trackingNumber: 'IPR-1', link: '/faculty/tracking?tracking=IPR-1' }, BASE);
    expect(mail.subject).toBe('Disclosure submitted: IPR-1');
    expect(mail.text).toContain(`${BASE}/faculty/tracking?tracking=IPR-1`);
  });

  it('keeps headers on one line, ignores non-relative links, and rejects unknown templates', () => {
    const mail = renderEmailTemplate('DISCLOSURE_SUBMITTED', { title: 'A\r\nBcc: x@y.z', trackingNumber: '', link: 'https://evil.example' }, BASE);
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text).not.toContain('evil.example');
    expect(mail.text).toContain(`${BASE}/login`);
    expect(() => renderEmailTemplate('NOPE', {}, BASE)).toThrow(UnknownEmailTemplateError);
  });

  it('builds the portal address from configuration', () => {
    expect(resolveAppBaseUrl({ CORS_ORIGIN: 'https://ipr.example.in/, http://x', APP_BASE_URL: undefined })).toBe('https://ipr.example.in');
    expect(resolveAppBaseUrl({ CORS_ORIGIN: 'http://localhost:3000', APP_BASE_URL: 'https://portal.example.in/' })).toBe('https://portal.example.in');
  });
});

describe('OutboxWorker', () => {
  let pool: { query: ReturnType<typeof vi.fn> };
  let sendEmail: ReturnType<typeof vi.fn>;
  const make = (reminderIntervalMs = 0) => new OutboxWorker({ pool: pool as unknown as Pool, emailService: { sendEmail: sendEmail as unknown as (to: string, subject: string, text: string) => Promise<void> }, baseUrl: BASE, workerId: 'test-worker', pollIntervalMs: 500, reminderIntervalMs, log: silent });
  const calls = () => pool.query.mock.calls.map((c) => ({ sql: String(c[0]), params: c[1] as unknown[] }));

  beforeEach(() => {
    pool = { query: vi.fn() };
    sendEmail = vi.fn().mockResolvedValue(undefined);
  });

  it('claims a batch, sends each email and completes the task', async () => {
    pool.query.mockResolvedValueOnce({ rows: [task()] }).mockResolvedValue({ rows: [{ complete_outbox_task_v1: true }] });
    const result = await make().runOnce();

    expect(result).toEqual({ claimed: 1, completed: 1, failed: 0 });
    expect(sendEmail).toHaveBeenCalledWith('student@paruluniversity.ac.in', 'Your project has reached Drafting (IPR-202612001-AAA)', expect.stringContaining('reached the Drafting stage'));
    const [claim, complete] = calls();
    expect(claim.sql).toContain('claim_outbox_tasks_v1');
    expect(claim.params).toEqual(['test-worker', 10, 120]);
    expect(complete.sql).toContain('complete_outbox_task_v1');
    expect(complete.params).toEqual([task().out_task_id, task().out_lease_token]);
  });

  it('fails the task (for retry) when the mail server rejects, and keeps going with the rest', async () => {
    const second = task({ out_task_id: '33333333-3333-4333-8333-333333333333' });
    sendEmail.mockRejectedValueOnce(new Error('EMAIL_DELIVERY_FAILED')).mockResolvedValueOnce(undefined);
    pool.query.mockResolvedValueOnce({ rows: [task(), second] }).mockResolvedValue({ rows: [{}] });
    const result = await make().runOnce();

    expect(result).toEqual({ claimed: 2, completed: 1, failed: 1 });
    const sql = calls().map((c) => c.sql);
    expect(sql[1]).toContain('fail_outbox_task_v1');
    expect(calls()[1].params).toEqual([task().out_task_id, task().out_lease_token, 'EMAIL_DELIVERY_FAILED']);
    expect(sql[2]).toContain('complete_outbox_task_v1');
  });

  it('fails unsupported task types and malformed payloads instead of dropping them', async () => {
    pool.query.mockResolvedValueOnce({ rows: [task({ out_task_type: 'SMS' }), task({ out_payload: { template: 'STAGE_CHANGED' } }), task({ out_payload: { to: 'a@b.c', template: 'NOPE', data: {} } })] }).mockResolvedValue({ rows: [{}] });
    const result = await make().runOnce();
    expect(result).toMatchObject({ claimed: 3, completed: 0, failed: 3 });
    expect(sendEmail).not.toHaveBeenCalled();
    const messages = calls().filter((c) => c.sql.includes('fail_outbox_task_v1')).map((c) => c.params[2]);
    expect(messages[0]).toContain('Unsupported outbox task type');
    expect(messages[1]).toContain('requires');
    expect(messages[2]).toContain('Unknown email template');
  });

  it('does nothing when the queue is empty', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    expect(await make().runOnce()).toEqual({ claimed: 0, completed: 0, failed: 0 });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  describe('stage reminders', () => {
    it('asks the database for due reminders, but no more often than the interval', async () => {
      pool.query.mockResolvedValue({ rows: [{ queued: 3 }] });
      const worker = make(60_000);
      expect(await worker.queueRemindersIfDue()).toBe(6);
      expect(String(pool.query.mock.calls[0][0])).toContain('queue_stage_reminders_v1');
      expect(await worker.queueRemindersIfDue()).toBe(0);
      expect(pool.query).toHaveBeenCalledTimes(2);
    });

    it('is switched off by an interval of 0', async () => {
      expect(await make(0).queueRemindersIfDue()).toBe(0);
      expect(pool.query).not.toHaveBeenCalled();
    });

    it('logs a failure and carries on, so the e-mail loop is never stopped by it', async () => {
      pool.query.mockRejectedValueOnce(new Error('permission denied'));
      const worker = make(60_000);
      expect(await worker.queueRemindersIfDue()).toBe(0);
      expect(silent.error).toHaveBeenCalled();
    });

    it('renders each reminder with the disclosure id and the real number of days', () => {
      const base = { title: 'Smart Irrigation', trackingNumber: 'IPR-1', disclosureId: 'd-123', link: '/admin/disclosures/d-123' };
      const six = renderEmailTemplate('STAGE_REMINDER', { ...base, stage: 'CELL_REVIEW', days: 6, milestone: 'D6' }, BASE);
      expect(six.subject).toBe('Reminder: disclosure IPR-1 has not been reviewed yet');
      expect(six.text).toContain('has not been reviewed yet');
      expect(six.text).toContain('since 6 days');
      expect(six.text).toContain('Disclosure id: d-123');
      expect(six.text).toContain(`${BASE}/admin/disclosures/d-123`);
      expect(renderEmailTemplate('STAGE_REMINDER', { ...base, stage: 'CELL_REVIEW', days: 12, milestone: 'D12' }, BASE).text).toContain('since 12 days');
      expect(renderEmailTemplate('STAGE_REMINDER', { ...base, stage: 'CELL_REVIEW', days: 15, milestone: 'DAILY' }, BASE).text).toContain('still not been reviewed');
      expect(renderEmailTemplate('STAGE_REMINDER', { ...base, stage: 'DRAFTING', days: 20, milestone: 'DAILY' }, BASE).text).toContain('Drafting has not been completed yet');
      const filing = renderEmailTemplate('STAGE_REMINDER', { ...base, stage: 'FILING', days: 1, milestone: 'DAILY' }, BASE);
      expect(filing.subject).toBe('Reminder: filing not done for IPR-1');
      expect(filing.text).toContain('for 1 day.');
    });

    it('refuses a reminder for a stage that has none', () => {
      expect(() => renderEmailTemplate('STAGE_REMINDER', { stage: 'GRANTED', days: 3 }, BASE)).toThrow(UnknownEmailTemplateError);
    });
  });

  describe('polling loop', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('polls on the interval, survives a failed cycle, and stops cleanly', async () => {
      pool.query.mockRejectedValueOnce(new Error('db down')).mockResolvedValue({ rows: [] });
      const worker = make();
      worker.start();
      await vi.advanceTimersByTimeAsync(1);
      expect(pool.query).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(600);
      expect(pool.query).toHaveBeenCalledTimes(2);
      await worker.stop();
      const count = pool.query.mock.calls.length;
      await vi.advanceTimersByTimeAsync(5000);
      expect(pool.query).toHaveBeenCalledTimes(count);
      expect(silent.error).toHaveBeenCalled();
    });
  });
});

describe('RealtimeHub', () => {
  const fakeRes = () => ({ write: vi.fn(), end: vi.fn() }) as unknown as Response & { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
  const A = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
  const B = 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
  const NID = '99999999-9999-4999-8999-999999999999';

  it('delivers a database event to the recipient only', () => {
    const hub = new RealtimeHub();
    const a = fakeRes();
    const b = fakeRes();
    hub.addStream(A, a);
    hub.addStream(B, b);
    hub.handleDatabaseEvent(JSON.stringify({ type: 'notification', recipient: A, id: NID }));
    expect(a.write).toHaveBeenCalledWith(`event: notification\ndata: {"id":"${NID}"}\n\n`);
    expect(b.write).not.toHaveBeenCalled();
  });

  it('ignores malformed, unknown and non-UUID payloads', () => {
    const hub = new RealtimeHub();
    const a = fakeRes();
    hub.addStream(A, a);
    for (const bad of [undefined, '', 'not json', '{"type":"other"}', JSON.stringify({ type: 'notification', recipient: 'x', id: NID }), JSON.stringify({ type: 'notification', recipient: A, id: '../etc' })]) {
      hub.handleDatabaseEvent(bad as string | undefined);
    }
    expect(a.write).not.toHaveBeenCalled();
  });

  it('removes a stream when asked, and limits open pages per user (oldest closed first)', () => {
    const hub = new RealtimeHub();
    const streams = Array.from({ length: 6 }, () => fakeRes());
    const removers = streams.map((s) => hub.addStream(A, s));
    expect(hub.connectionCount(A)).toBe(5);
    expect(streams[0].end).toHaveBeenCalled();
    removers[5]();
    expect(hub.connectionCount(A)).toBe(4);
    expect(hub.publish(B, 'notification', {})).toBe(0);
  });

  it('closes every stream on stop', async () => {
    const hub = new RealtimeHub();
    const a = fakeRes();
    hub.addStream(A, a);
    await hub.stop();
    expect(a.end).toHaveBeenCalled();
    expect(hub.connectionCount()).toBe(0);
  });
});
