import { describe, it, expect, vi } from 'vitest';
import { CreateAttachmentSchema, ChatAttachmentRegistrationSchema } from '@ipr/shared';
import { escapeCsvField } from '../src/controllers/reporting.controller.js';
import { documentBytesMatchExtension } from '../src/controllers/attachment-upload.controller.js';
import { buildContentDisposition } from '../src/controllers/attachment-download.controller.js';
import { AuthService } from '../src/services/auth.service.js';

describe('security audit fixes', () => {
  describe('CSV export cannot carry spreadsheet formulas', () => {
    it.each(['=HYPERLINK("http://evil","x")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd'])('neutralises %j', (value) => {
      const out = escapeCsvField(value);
      expect(out.replace(/^"/, '').startsWith("'")).toBe(true);
    });
    it('keeps ordinary values and still quotes commas, quotes and line breaks', () => {
      expect(escapeCsvField('Smart irrigation')).toBe('Smart irrigation');
      expect(escapeCsvField('2026-12-01T10:00:00Z')).toBe('2026-12-01T10:00:00Z');
      expect(escapeCsvField('a,b')).toBe('"a,b"');
      expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
      expect(escapeCsvField(null)).toBe('');
    });
  });

  describe('uploaded bytes must match the file type', () => {
    it('accepts real signatures', () => {
      expect(documentBytesMatchExtension(Buffer.from('%PDF-1.7\n'), '.pdf')).toBe(true);
      expect(documentBytesMatchExtension(Buffer.concat([Buffer.from('junk before header '), Buffer.from('%PDF-1.4')]), '.pdf')).toBe(true);
      expect(documentBytesMatchExtension(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), '.png')).toBe(true);
      expect(documentBytesMatchExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), '.jpg')).toBe(true);
      expect(documentBytesMatchExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), '.jpeg')).toBe(true);
      expect(documentBytesMatchExtension(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]), '.zip')).toBe(true);
      expect(documentBytesMatchExtension(Buffer.from([0x50, 0x4b, 0x05, 0x06]), '.zip')).toBe(true);
    });
    it('rejects a web page or program saved under a document name', () => {
      const html = Buffer.from('<html><script>alert(document.domain)</script></html>');
      for (const ext of ['.pdf', '.png', '.jpg', '.jpeg', '.zip']) expect(documentBytesMatchExtension(html, ext)).toBe(false);
      expect(documentBytesMatchExtension(Buffer.from('MZ\x90\x00'), '.pdf')).toBe(false);
    });
    it('does not find a PDF header buried past the first 1 KB', () => {
      expect(documentBytesMatchExtension(Buffer.concat([Buffer.alloc(2048, 0x20), Buffer.from('%PDF-1.4')]), '.pdf')).toBe(false);
    });
  });

  describe('file names', () => {
    const base = { disclosureId: '11111111-1111-4111-8111-111111111111', fileSizeBytes: 10, mimeType: 'application/pdf', sha256Hash: 'a'.repeat(64) };
    it('refuses control characters, including a NUL that used to cause a server error', () => {
      for (const fileName of ['x.pdf\u0000.exe', 'a\r\nSet-Cookie: x=1.pdf', 'tab\there.pdf']) {
        expect(CreateAttachmentSchema.safeParse({ ...base, fileName }).success).toBe(false);
        expect(ChatAttachmentRegistrationSchema.safeParse({ fileName, fileSizeBytes: 10, mimeType: 'application/pdf', sha256Hash: 'a'.repeat(64) }).success).toBe(false);
      }
      expect(CreateAttachmentSchema.safeParse({ ...base, fileName: 'Prototype drawing (v2).pdf' }).success).toBe(true);
    });
    it('download name never carries a path or a header break', () => {
      const header = buildContentDisposition('../../etc/passwd\r\nX-Evil: 1.pdf');
      expect(header).not.toMatch(/[\r\n]/);
      expect(header).toContain('attachment;');
      expect(header).not.toContain('../');
      expect(header.split('\n').length).toBe(1);
    });
  });

  describe('registration emails escape the name', () => {
    it('does not put markup from the name into the HTML body', async () => {
      const sendEmail = vi.fn().mockResolvedValue(undefined);
      const pool = { query: vi.fn().mockResolvedValue({ rows: [{ user_id: 'u' }] }) };
      await new AuthService().registerStudent(pool as never, { sendEmail } as never, 'http://localhost:3000', {
        email: 'victim@paruluniversity.ac.in', fullName: '<a href="https://evil.example">Click to confirm</a>', password: 'Abcdef1!x', role: 'Student'
      });
      const html = String(sendEmail.mock.calls[0][3]);
      expect(html).not.toContain('<a href="https://evil.example">');
      expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;');
    });
  });
});
