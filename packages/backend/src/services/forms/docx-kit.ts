import {
  AlignmentType, BorderStyle, Document, Footer, ImageRun, LineNumberRestartFormat, PageBreak, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType, UnderlineType, type FileChild, type ISectionOptions
} from 'docx';
import type { CaseFormData } from './model.js';

export const FONT = 'Times New Roman';
const SIZE = 22; // 11 pt
const BORDER = { style: BorderStyle.SINGLE, size: 4, color: '000000' } as const;
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;
const NO_BORDERS = { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER };

/** Usable width of an A4 page with 2 cm side margins, in twips. */
export const PAGE_WIDTH = 9638;

export const run = (
  text: string,
  o: { bold?: boolean; italics?: boolean; size?: number; underline?: boolean; strike?: boolean } = {}
) =>
  new TextRun({
    text,
    font: FONT,
    size: o.size ?? SIZE,
    bold: o.bold,
    italics: o.italics,
    underline: o.underline ? { type: UnderlineType.SINGLE } : undefined,
    strike: o.strike
  });

export interface ParaOptions {
  bold?: boolean;
  italics?: boolean;
  size?: number;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  before?: number;
  lineSpacing?: number;
  after?: number;
  strike?: boolean;
  underline?: boolean;
}

export function para(text: string, o: ParaOptions = {}): Paragraph {
  return new Paragraph({
    alignment: o.align ?? AlignmentType.LEFT,
    spacing: {
      before: o.before ?? 0,
      after: o.after ?? 80,
      line: o.lineSpacing ?? 360
    },
    children: [run(text, o)]
  });
}

export const center = (text: string, o: ParaOptions = {}) => para(text, { ...o, align: AlignmentType.CENTER });

/** A paragraph of mixed runs, e.g. a label in bold followed by a value. */
export function mixed(parts: Array<{ text: string; bold?: boolean; italics?: boolean }>, o: Pick<ParaOptions, 'align' | 'before' | 'after'> = {}): Paragraph {
  return new Paragraph({
    alignment: o.align ?? AlignmentType.LEFT,
    spacing: { before: o.before ?? 0, after: o.after ?? 80 },
    children: parts.map((p) => run(p.text, p))
  });
}

export const blank = (after = 120) => new Paragraph({ spacing: { after }, children: [] });

/** "(✔)" when ticked, "(  )" when not, for the tick-the-category rows. */
export const tick = (on: boolean) => (on ? '( ✔ )' : '(   )');
export const box = (on: boolean) => (on ? '☑' : '☐');

export interface CellOptions {
  width?: number;
  bold?: boolean;
  shade?: boolean;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  columnSpan?: number;
  borders?: boolean;
  lines?: string[];
  children?: Paragraph[];
  underline?: boolean;
  noBorder?: boolean;
}

export function cell(text: string, o: CellOptions = {}): TableCell {
  const lines = o.lines ?? text.split('\n');
  return new TableCell({
    width: o.width ? { size: o.width, type: WidthType.DXA } : undefined,
    columnSpan: o.columnSpan,
    borders: o.borders === false ? NO_BORDERS : BORDERS,
    verticalAlign: o.borders === false ? VerticalAlign.TOP : VerticalAlign.CENTER,
    shading: o.shade ? { fill: 'EDEDED', color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: o.children ?? lines.map((l) => new Paragraph({ alignment: o.align ?? AlignmentType.LEFT, spacing: { after: 20 }, children: [run(l, { bold: o.bold })] }))
  });
}

export function table(rows: TableRow[], widths: number[]): Table {
  return new Table({ width: { size: PAGE_WIDTH, type: WidthType.DXA }, columnWidths: widths, rows });
}

export const row = (cells: TableCell[]) => new TableRow({ children: cells, cantSplit: true });

/** A two-column "label | value" table row, the layout every form uses for NAME / NATIONALITY / ADDRESS. */
export function labelRows(items: Array<[string, string, string]>): Table {
  const w = [700, 2200, PAGE_WIDTH - 2900];
  return table(items.map(([tag, label, value]) => row([cell(tag, { width: w[0], bold: true }), cell(label, { width: w[1], bold: true }), cell(value, { width: w[2] })])), w);
}

/** The header block printed at the top of every form. */
export function formHeader(num: number, actLines: string[], title: string, citation: string): Paragraph[] {
  return [
    center(`FORM ${num}`, { bold: true, size: 26, after: 40 }),
    ...actLines.map((l) => center(l, { bold: true, after: 20 })),
    center(title, { bold: true, before: 120, after: 40 }),
    center(citation, { after: 160 })
  ];
}

/** "2nd day of December, 2026" style date, in Indian time. */
export function longDate(d: Date): { dayOrdinal: string; month: string; year: string; plain: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = Number(get('day'));
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th';
  const month = get('month');
  const year = get('year');
  return { dayOrdinal: `${day}${suffix}`, month, year, plain: `${String(day).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${year}` };
}

export function dateLine(d: Date): string {
  const l = longDate(d);
  return `Dated ${l.dayOrdinal} day of ${l.month}, ${l.year}.`;
}

/** DD.MM.YYYY for a YYYY-MM-DD value, '' if empty. */
export function shortDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

type ImageKind = { type: 'png' | 'jpg'; width: number; height: number };

/** Read the pixel size from the file header; null if it is not a PNG or JPEG we can measure. */
export function imageInfo(buf: Buffer): ImageKind | null {
  if (buf.length > 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i += 1; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: 'jpg', height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** A signature image scaled to fit, as a paragraph; null when the bytes are not a PNG/JPEG we can measure. */
export function signatureParagraph(sig: { dataBase64: string } | null | undefined, maxWidth: number, maxHeight: number, align: (typeof AlignmentType)[keyof typeof AlignmentType]): Paragraph | null {
  if (!sig) return null;
  const buf = Buffer.from(sig.dataBase64, 'base64');
  const info = imageInfo(buf);
  if (!info || info.width <= 0 || info.height <= 0) return null;
  const scale = Math.min(maxWidth / info.width, maxHeight / info.height, 1);
  return new Paragraph({
    alignment: align,
    spacing: { before: 60, after: 40 },
    children: [new ImageRun({ type: info.type, data: buf, transformation: { width: Math.round(info.width * scale), height: Math.round(info.height * scale) } })]
  });
}

/** The agent's block at the foot of a form: signature image, then name and IN/PA number. */
export function agentSignBlock(
  data: CaseFormData,
  caption = 'Name and Sign of the Applicant’s Agent',
  includeDetails = true
): Paragraph[] {
  const out: Paragraph[] = [];
  const sig = data.signature ? Buffer.from(data.signature.dataBase64, 'base64') : null;
  const info = sig ? imageInfo(sig) : null;
  if (sig && info && info.width > 0 && info.height > 0) {
    const scale = Math.min(180 / info.width, 70 / info.height, 1);
    out.push(new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 200, after: 40 },
      children: [new ImageRun({ type: info.type, data: sig, transformation: { width: Math.round(info.width * scale), height: Math.round(info.height * scale) } })]
    }));
  } else {
    out.push(new Paragraph({ spacing: { before: 600, after: 40 }, children: [] }));
  }
  const name = (data.agent.fullName ?? '').trim();
  const reg = (data.agent.registrationNumber ?? '').trim();
  out.push(para(caption, { bold: true, align: AlignmentType.RIGHT, after: includeDetails ? 20 : 120 }));
  if (includeDetails && name) out.push(para(name, { align: AlignmentType.RIGHT, after: 20 }));
  if (includeDetails && reg) out.push(para(reg, { align: AlignmentType.RIGHT, after: 120 }));
  return out;
}

export function addressee(lines: string[]): Paragraph[] {
  return [para('To,', { before: 160, after: 20 }), ...lines.map((l) => para(l, { bold: true, after: 20 }))];
}

export const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

function pageFooter(): { default: Footer } {
  return {
    default: new Footer({
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            run('Page '),
            new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: SIZE, bold: true }),
            run(' of '),
            new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: SIZE, bold: true })
          ]
        })
      ]
    })
  };
}

export interface DocumentSectionInput {
  children: FileChild[];
  lineNumbers?: boolean;
}

export function makeSectionedDocument(title: string, sectionInputs: DocumentSectionInput[], options: { pageNumbers?: boolean } = {}): Document {
  const sections: ISectionOptions[] = sectionInputs.map((sec) => ({
    properties: {
      page: {
        size: { width: 11906, height: 16838 },
        margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 }
      },
      ...(sec.lineNumbers
        ? {
            lineNumbers: {
              countBy: 5,
              start: 1,
              restart: LineNumberRestartFormat.NEW_PAGE
            }
          }
        : {})
    },
    ...(options.pageNumbers ? { footers: pageFooter() } : {}),
    children: sec.children
  }));

  return new Document({
    creator: 'IPR Portal',
    title,
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    sections
  });
}

export function makeDocument(title: string, children: FileChild[], options: { pageNumbers?: boolean } = {}): Document {
  return makeSectionedDocument(title, [{ children }], options);
}
