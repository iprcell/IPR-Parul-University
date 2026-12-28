import crypto from 'node:crypto';
import os from 'node:os';
import type { Pool } from 'pg';
import { logger as defaultLogger } from '../config/logger.config.js';
import { renderEmailTemplate } from './email-templates.js';

interface ClaimedTask {
  out_task_id: string;
  out_task_type: string;
  out_payload: Record<string, unknown>;
  out_lease_token: string;
  out_retry_count: number;
}

export interface OutboxWorkerOptions {
  /** Pool connected as the dedicated ipr_worker role (the only role allowed to use the task gateways). */
  readonly pool: Pool;
  readonly emailService: { sendEmail(to: string, subject: string, text: string): Promise<void> };
  /** Public portal address used for links inside emails. */
  readonly baseUrl: string;
  readonly workerId?: string;
  readonly pollIntervalMs?: number;
  readonly batchSize?: number;
  readonly leaseSeconds?: number;
  /** How often to ask the database for due stage reminders; 0 turns them off. Default 5 minutes. */
  readonly reminderIntervalMs?: number;
  readonly log?: Pick<typeof defaultLogger, 'info' | 'warn' | 'error'>;
}

export interface RunResult {
  claimed: number;
  completed: number;
  failed: number;
}

/**
 * Background worker for the transactional outbox (public.outbox_tasks).
 *
 * Tasks are written by database triggers in the same transaction as the event that caused them.
 * The worker claims a batch with a lease (SKIP LOCKED), sends each email, and then completes or
 * fails the task. Failures are retried by the database and dead-lettered after max_retries, so a
 * mail server outage delays emails but never loses them. A crashed worker's tasks are re-claimed
 * once their lease expires.
 */
export class OutboxWorker {
  private readonly workerId: string;
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private readonly leaseSeconds: number;
  private readonly log: NonNullable<OutboxWorkerOptions['log']>;
  private readonly reminderIntervalMs: number;
  private lastReminderRun = 0;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopping = false;
  private current: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: OutboxWorkerOptions) {
    this.workerId = options.workerId ?? `${os.hostname()}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
    this.pollIntervalMs = options.pollIntervalMs ?? 5_000;
    this.batchSize = options.batchSize ?? 10;
    this.leaseSeconds = options.leaseSeconds ?? 120;
    this.log = options.log ?? defaultLogger;
    this.reminderIntervalMs = options.reminderIntervalMs ?? 5 * 60_000;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.stopping = false;
    this.log.info({ workerId: this.workerId, pollIntervalMs: this.pollIntervalMs }, 'Outbox worker started');
    this.schedule(0);
  }

  public async stop(): Promise<void> {
    this.stopping = true;
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.current.catch(() => undefined);
    this.log.info({ workerId: this.workerId }, 'Outbox worker stopped');
  }

  private schedule(delayMs: number): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      this.current = this.queueRemindersIfDue()
        .then(() => this.runOnce())
        .catch((err: unknown) => {
          this.log.error({ err: err instanceof Error ? err.message : String(err) }, 'Outbox worker cycle failed');
        })
        .finally(() => this.schedule(this.pollIntervalMs));
    }, delayMs);
    this.timer.unref?.();
  }

  /**
   * Queues the stage reminders for the Administrators (migration 029). The database decides what is due and never
   * repeats a reminder, so this only has to ask now and then. A failure is logged and never stops the e-mail loop.
   */
  public async queueRemindersIfDue(): Promise<number> {
    if (this.reminderIntervalMs <= 0 || Date.now() - this.lastReminderRun < this.reminderIntervalMs) return 0;
    this.lastReminderRun = Date.now();
    let totalQueued = 0;
    try {
      const res = await this.options.pool.query<{ queued: number }>('SELECT public.queue_stage_reminders_v1() AS queued');
      const queued = Number(res.rows[0]?.queued ?? 0);
      if (queued > 0) this.log.info({ queued }, 'Stage reminder e-mails queued');
      totalQueued += queued;
    } catch (err) {
      this.log.error({ err: err instanceof Error ? err.message : String(err) }, 'Stage reminders could not be queued');
    }
    try {
      const hearingQueued = await this.queueHearingReminders();
      if (hearingQueued > 0) this.log.info({ hearingQueued }, 'Hearing reminder notifications & e-mails queued');
      totalQueued += hearingQueued;
    } catch (err) {
      this.log.error({ err: err instanceof Error ? err.message : String(err) }, 'Hearing reminders could not be queued');
    }
    return totalQueued;
  }

  private async queueHearingReminders(): Promise<number> {
    const res = await this.options.pool.query<{ queued: number }>('SELECT public.queue_hearing_reminders_v1() AS queued');
    return Number(res.rows[0]?.queued ?? 0);
  }

  /** Claims and processes one batch. Exposed for tests and for an immediate flush. */
  public async runOnce(): Promise<RunResult> {
    const result: RunResult = { claimed: 0, completed: 0, failed: 0 };
    const claim = await this.options.pool.query<ClaimedTask>(
      'SELECT * FROM public.claim_outbox_tasks_v1($1::text, $2::integer, $3::integer)',
      [this.workerId, this.batchSize, this.leaseSeconds]
    );
    result.claimed = claim.rows.length;

    for (const task of claim.rows) {
      if (this.stopping) break;
      try {
        await this.handle(task);
        const done = await this.options.pool.query<{ complete_outbox_task_v1: boolean }>(
          'SELECT public.complete_outbox_task_v1($1::uuid, $2::uuid)',
          [task.out_task_id, task.out_lease_token]
        );
        if (done.rows[0]?.complete_outbox_task_v1 === false) {
          this.log.warn({ taskId: task.out_task_id }, 'Outbox task lease expired before completion; it may be sent again');
        }
        result.completed += 1;
      } catch (err) {
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        this.log.warn({ taskId: task.out_task_id, taskType: task.out_task_type, attempt: task.out_retry_count + 1, err: message }, 'Outbox task failed');
        await this.options.pool.query(
          'SELECT public.fail_outbox_task_v1($1::uuid, $2::uuid, $3::text)',
          [task.out_task_id, task.out_lease_token, message]
        );
        result.failed += 1;
      }
    }
    return result;
  }

  private async handle(task: ClaimedTask): Promise<void> {
    if (task.out_task_type !== 'SEND_EMAIL') {
      throw new Error(`Unsupported outbox task type: ${task.out_task_type}`);
    }
    const payload = task.out_payload ?? {};
    const to = typeof payload.to === 'string' ? payload.to : '';
    const template = typeof payload.template === 'string' ? payload.template : '';
    if (!to || !template) throw new Error('SEND_EMAIL payload requires "to" and "template"');

    const data = (payload.data && typeof payload.data === 'object' ? payload.data : {}) as Record<string, unknown>;
    const email = renderEmailTemplate(template, data, this.options.baseUrl);
    await this.options.emailService.sendEmail(to, email.subject, email.text);
  }
}
