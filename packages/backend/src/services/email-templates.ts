export interface RenderedEmail {
  readonly subject: string;
  readonly text: string;
}

export class UnknownEmailTemplateError extends Error {
  constructor(template: string) {
    super(`Unknown email template: ${template}`);
    this.name = 'UnknownEmailTemplateError';
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** Header values must be a single line. */
const oneLine = (v: string): string => v.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);

const SIGNATURE = ['', 'Regards,', 'IPR Cell, Parul University'].join('\n');

/**
 * Plain-text emails queued by the database (public.outbox_tasks, task_type SEND_EMAIL).
 * `data` is built by the database triggers; `baseUrl` is the public portal address.
 */
export function renderEmailTemplate(template: string, data: Record<string, unknown>, baseUrl: string): RenderedEmail {
  const title = str(data.title) || 'your disclosure';
  const trackingNumber = str(data.trackingNumber);
  const link = str(data.link);
  const where = link.startsWith('/') ? `${baseUrl}${link}` : `${baseUrl}/login`;

  switch (template) {
    case 'DISCLOSURE_SUBMITTED':
      return {
        subject: oneLine(`Disclosure submitted: ${trackingNumber || title}`),
        text: [
          'Dear Researcher,',
          '',
          `Your invention disclosure "${title}" has been submitted to the IPR Cell.`,
          trackingNumber ? `Tracking number: ${trackingNumber}` : '',
          '',
          `You can follow its progress at: ${where}`,
          SIGNATURE
        ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')
      };

    case 'STAGE_CHANGED': {
      const stageLabel = str(data.stageLabel) || str(data.stage);
      const closed = data.closed === true;
      const headline = closed
        ? `Your patent case was closed as ${stageLabel}.`
        : `Your project has reached the ${stageLabel} stage.`;
      return {
        subject: oneLine(closed
          ? `Patent case ${trackingNumber || title} closed as ${stageLabel}`
          : `Your project has reached ${stageLabel}${trackingNumber ? ` (${trackingNumber})` : ''}`),
        text: [
          'Dear Researcher,',
          '',
          headline,
          '',
          `Disclosure: ${title}`,
          trackingNumber ? `Tracking number: ${trackingNumber}` : '',
          `Stage: ${stageLabel}`,
          '',
          `Track it here: ${where}`,
          SIGNATURE
        ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')
      };
    }

    case 'REVISION_REQUESTED': {
      const remark = str(data.remark);
      return {
        subject: oneLine(`Revision requested: ${trackingNumber || title}`),
        text: [
          'Dear Researcher,',
          '',
          'The IPR Cell has reviewed your invention disclosure and asked you to revise it before it can proceed.',
          '',
          `Disclosure: ${title}`,
          trackingNumber ? `Tracking number: ${trackingNumber}` : '',
          remark ? `Remark from the IPR Cell: ${remark}` : '',
          '',
          `Your disclosure is open for editing again. Please update it and submit it once more: ${where}`,
          SIGNATURE
        ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')
      };
    }

    case 'HEARING_SCHEDULED': {
      const when = str(data.when);
      const notes = str(data.notes);
      return {
        subject: oneLine(`Hearing date set${trackingNumber ? ` (${trackingNumber})` : ''}${when ? `: ${when}` : ''}`),
        text: [
          'Dear Researcher,',
          '',
          `The hearing for your patent case has been scheduled${when ? ` for ${when}` : ''}.`,
          '',
          `Disclosure: ${title}`,
          trackingNumber ? `Tracking number: ${trackingNumber}` : '',
          notes ? `Notes: ${notes}` : '',
          '',
          `Details: ${where}`,
          SIGNATURE
        ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')
      };
    }

    case 'HEARING_REMINDER': {
      const when = str(data.when);
      const daysLeft = str(data.daysLeft);
      const appNo = str(data.applicationNumber);
      const ref = appNo || trackingNumber;
      const dayLabel = daysLeft === '1' ? 'tomorrow (1 day left)' : `in ${daysLeft || '7'} days`;
      return {
        subject: oneLine(`Hearing Reminder (${dayLabel})${ref ? ` - ${ref}` : ''}`),
        text: [
          'Dear Team,',
          '',
          `This is a reminder that a patent hearing is scheduled ${dayLabel}${when ? ` on ${when}` : ''}.`,
          '',
          `Patent: ${title}`,
          ref ? `Application / Tracking No.: ${ref}` : '',
          '',
          `View case: ${where}`,
          SIGNATURE
        ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')
      };
    }

    case 'STAGE_REMINDER': {
      const stage = str(data.stage);
      const days = typeof data.days === 'number' ? data.days : Number(data.days);
      const dayText = Number.isFinite(days) ? `${days} day${days === 1 ? '' : 's'}` : 'several days';
      const disclosureId = str(data.disclosureId);
      const ref = trackingNumber || disclosureId || title;
      const facts: Record<string, { subject: string; line: string }> = {
        CELL_REVIEW: {
          subject: `Reminder: disclosure ${ref} has not been reviewed yet`,
          line: str(data.milestone) === 'D12' || str(data.milestone) === 'D6'
            ? `The disclosure has not been reviewed yet. It has been waiting in Cell Review since ${dayText}.`
            : `The disclosure has still not been reviewed. It has been waiting in Cell Review since ${dayText}.`
        },
        DRAFTING: { subject: `Reminder: drafting not completed for ${ref}`, line: `Drafting has not been completed yet. The case has been in Drafting for ${dayText}.` },
        FILING: { subject: `Reminder: filing not done for ${ref}`, line: `Filing has not been done yet. The case has been in Filing for ${dayText}.` }
      };
      const fact = facts[stage];
      if (!fact) throw new UnknownEmailTemplateError(`${template}:${stage}`);
      return {
        subject: oneLine(fact.subject),
        text: [
          'Dear Administrator,',
          '',
          fact.line,
          '',
          `Disclosure: ${title}`,
          trackingNumber ? `Tracking number: ${trackingNumber}` : '',
          disclosureId ? `Disclosure id: ${disclosureId}` : '',
          '',
          `Open it here: ${where}`,
          SIGNATURE
        ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')
      };
    }

    case 'SUPPORT_MESSAGE_RECEIVED': {
      const name = oneLine(str(data.name));
      const topic = oneLine(str(data.topic));
      return {
        subject: oneLine(`We received your message${topic ? `: ${topic}` : ''}`),
        text: [
          `Dear ${name || 'Researcher'},`,
          '',
          'Thank you for contacting the IPR Cell. Your message has been received and an Administrator will respond through the portal.',
          '',
          topic ? `Topic: ${topic}` : '',
          trackingNumber ? `Tracking number: ${trackingNumber}` : '',
          '',
          `You can see replies under Support in the portal: ${baseUrl}/login`,
          SIGNATURE
        ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')
      };
    }

    default:
      throw new UnknownEmailTemplateError(template);
  }
}
