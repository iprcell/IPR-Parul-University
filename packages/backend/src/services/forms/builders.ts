import { AlignmentType, Packer, Paragraph, Table, TableCell, TableRow, WidthType, VerticalAlign, type FileChild } from 'docx';
import PDFDocument from 'pdfkit';
import {
  addressee, agentSignBlock, blank, box, cell, center, dateLine, formHeader, labelRows, longDate, makeDocument,
  makeSectionedDocument, PAGE_WIDTH, pageBreak, para, row, run, shortDate, signatureParagraph, table, tick, type DocumentSectionInput, type ParaOptions
} from './docx-kit.js';
import {
  applicantParties, checkForm, FORM_NUMBERS, inventorParties, inventorName, type CaseFormData, type FormNumber, type FormReadiness, type Party
} from './model.js';

const ACT = ['THE PATENTS ACT, 1970', '(39 of 1970)', '&', 'THE PATENTS RULES, 2003'];
const OFFICE_LINES = ['Mumbai / Chennai / Delhi / Kolkata'];
const CONTROLLER = ['The Controller of Patents', 'The Indian Patent Office,', `At ${OFFICE_LINES[0]}`];

const t = (v: string | null | undefined) => (v ?? '').trim();

function applicantRows(data: CaseFormData): FileChild[] {
  const parties = applicantParties(data);
  const out: FileChild[] = [];
  parties.forEach((a, i) => {
    out.push(
      labelRows([
        ['a)', 'NAME:', a.name],
        ['b)', 'NATIONALITY:', a.nationality],
        ['c)', 'ADDRESS:', a.address]
      ])
    );
    if (i < parties.length - 1) out.push(blank(60));
  });
  return out;
}

function applicantNamesText(data: CaseFormData): string {
  return applicantParties(data).map((a) => a.name).filter(Boolean).join(', ') || '____________________';
}

function titleQuoted(data: CaseFormData): string {
  const title = t(data.title).toUpperCase();
  return title ? `“${title}”` : '“____________________”';
}

/** Cells for one person in the Form 1 applicant / inventor tables (single table, no nested box). */
function personTable(heading: string, people: Array<{ party: Party; street: string }>): FileChild[] {
  const w = [2700, 1700, 1900, PAGE_WIDTH - 6300];
  const lw = 1150;
  const vw = w[3] - lw;
  const gridWidths = [w[0], w[1], w[2], lw, vw];

  const rows: TableRow[] = [
    new TableRow({
      children: [
        cell('Name in Full', { width: w[0], bold: true, shade: true }),
        cell('Nationality', { width: w[1], bold: true, shade: true }),
        cell('Country of Residence', { width: w[2], bold: true, shade: true }),
        new TableCell({
          width: { size: w[3], type: WidthType.DXA },
          columnSpan: 2,
          shading: { fill: 'E6E6E6', color: 'auto' },
          children: [new Paragraph({ children: [run(heading, { bold: true })] })]
        })
      ]
    })
  ];

  const spanCell = (text: string, width: number, bold = false) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      rowSpan: 5,
      verticalAlign: VerticalAlign.CENTER,
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [run(text.toUpperCase(), { bold })]
        })
      ]
    });

  const metaRow = (label: string, value: string) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: lw, type: WidthType.DXA },
          children: [new Paragraph({ children: [run(label, { bold: true })] })]
        }),
        new TableCell({
          width: { size: vw, type: WidthType.DXA },
          children: [new Paragraph({ children: [run(value)] })]
        })
      ]
    });

  for (const { party, street } of people) {
    rows.push(
      new TableRow({
        children: [
          spanCell(t(party.name), w[0], true),
          spanCell(t(party.nationality), w[1]),
          spanCell(t(party.country), w[2]),
          new TableCell({
            width: { size: w[3], type: WidthType.DXA },
            columnSpan: 2,
            children: [new Paragraph({ children: [run(t(street).toUpperCase())] })]
          })
        ]
      }),
      metaRow('City', t(party.city).toUpperCase()),
      metaRow('State', t(party.state).toUpperCase()),
      metaRow('Country', t(party.country).toUpperCase()),
      metaRow('Pin Code', t(party.pincode))
    );
  }

  return [
    new Table({
      width: { size: PAGE_WIDTH, type: WidthType.DXA },
      columnWidths: gridWidths,
      rows
    })
  ];
}

const section = (text: string, o: ParaOptions = {}) => para(text, { bold: true, before: 200, after: 80, ...o });

/** Rows that only carry headings (sections 8 to 11): printed empty because the portal files original applications only. */
function emptyGrid(headers: string[]): FileChild {
  const w = headers.map((_, i) => (i < headers.length - 1 ? Math.floor(PAGE_WIDTH / headers.length) : PAGE_WIDTH - Math.floor(PAGE_WIDTH / headers.length) * (headers.length - 1)));
  return table([
    row(headers.map((h, i) => cell(h, { width: w[i], bold: true, shade: true }))),
    row(headers.map((_, i) => cell(' ', { width: w[i] })))
  ], w);
}

function buildForm1(data: CaseFormData, now: Date): FileChild[] {
  const applicants = applicantParties(data);
  const inventors = inventorParties(data);
  const agent = data.agent;
  const out: FileChild[] = [
    ...formHeader(1, ACT, 'APPLICATION FOR GRANT OF PATENT', '(See sections 7, 54 & 135 and rule 20(1))')
  ];

  const ow = [PAGE_WIDTH];
  out.push(table([row([cell('', { width: ow[0], lines: ['(FOR OFFICE USE ONLY)', 'Application No.:', 'Filing Date:', 'Amount of Fee paid:', 'CBR No.:', 'Signature:'] })])], ow));

  out.push(section('1. APPLICANT’S REFERENCE / IDENTIFICATION NO. (AS ALLOTTED BY OFFICE)'));
  out.push(table([row([cell(' ', { width: PAGE_WIDTH })])], [PAGE_WIDTH]));

  out.push(section('2. TYPE OF APPLICATION [Please tick (✔) at the appropriate category]'));

  const subColWidth = Math.floor(PAGE_WIDTH / 6);
  const subWidths = [
    subColWidth,
    subColWidth,
    subColWidth,
    subColWidth,
    subColWidth,
    PAGE_WIDTH - subColWidth * 5
  ];
  const topWidths = [
    subWidths[0] + subWidths[1],
    subWidths[2] + subWidths[3],
    subWidths[4] + subWidths[5]
  ];

  const topHeaderCell = (label: string, checked: boolean, width: number, columnSpan: number) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      columnSpan,
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [run(`${label} ${tick(checked)}`)]
        })
      ]
    });

  const subOptionCell = (label: string, checked: boolean, width: number) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [run(`${label} ${tick(checked)}`)]
        })
      ]
    });

  out.push(
    new Table({
      width: { size: PAGE_WIDTH, type: WidthType.DXA },
      columnWidths: subWidths,
      rows: [
        new TableRow({
          children: [
            topHeaderCell('Ordinary', true, topWidths[0], 2),
            topHeaderCell('Convention', false, topWidths[1], 2),
            topHeaderCell('PCT-NP', false, topWidths[2], 2)
          ]
        }),
        new TableRow({
          children: [
            subOptionCell('Divisional', false, subWidths[0]),
            subOptionCell('Patent of Addition', false, subWidths[1]),
            subOptionCell('Divisional', false, subWidths[2]),
            subOptionCell('Patent of Addition', false, subWidths[3]),
            subOptionCell('Divisional', false, subWidths[4]),
            subOptionCell('Patent of Addition', false, subWidths[5])
          ]
        })
      ]
    })
  );


  out.push(section('3A. APPLICANT(S)'));
  out.push(...personTable('Address of the Applicant', applicants.map((party) => ({ party, street: party.street }))));

  out.push(section('3B. CATEGORY OF APPLICANT [Please tick (✔) at the appropriate category]'));
  const cw = [PAGE_WIDTH / 4, PAGE_WIDTH / 4, PAGE_WIDTH / 4, PAGE_WIDTH - Math.floor(PAGE_WIDTH / 4) * 3];
  out.push(table([
    row([cell('Other than Natural Person', { columnSpan: 4, bold: true, shade: true })]),
    row([cell(`Natural Person ${tick(false)}`, { width: cw[0] }), cell(`Small Entity ${tick(false)}`, { width: cw[1] }), cell(`Startup ${tick(false)}`, { width: cw[2] }), cell(`Others ${tick(true)}`, { width: cw[3] })])
  ], cw));

  out.push(section('4. INVENTOR(S) [Please tick (✔) at the appropriate category]'));
  out.push(table([row([cell('Are all the inventor(s) same as the applicant(s) named above?', { width: PAGE_WIDTH - 3000 }), cell(`Yes ${tick(false)}`, { width: 1500 }), cell(`No ${tick(true)}`, { width: 1500 })])], [PAGE_WIDTH - 3000, 1500, 1500]));
  out.push(blank(60));
  out.push(...personTable('Address of the Inventor', inventors.map((party) => ({ party, street: party.street }))));

  out.push(
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { before: 140, after: 60, line: 360 },
      children: [
        run('5. TITLE OF THE INVENTION: ', { bold: true }),
        run(titleQuoted(data).toUpperCase())
      ]
    })
  );

  out.push(section('6. AUTHORISED REGISTERED PATENT AGENT(S)'));
  const kw = [2200, PAGE_WIDTH - 2200];
  out.push(table([
    row([cell('IN/PA No.', { width: kw[0], bold: true }), cell(t(agent.registrationNumber), { width: kw[1] })]),
    row([cell('Name', { width: kw[0], bold: true }), cell(t(agent.fullName).toUpperCase(), { width: kw[1], bold: true })]),
    row([cell('Mobile No.', { width: kw[0], bold: true }), cell(t(agent.mobile), { width: kw[1], bold: true })])
  ], kw));

  const extraEmails = t(agent.email)
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter((mail) => mail && mail.toLowerCase() !== 'iprcell@paruluniversity.ac.in');
  const rightEmails = extraEmails.length > 0 ? extraEmails.join(', ') : 'ipr.cr4d@paruluniversity.ac.in';
  const emailValue = `iprcell@paruluniversity.ac.in          ${rightEmails}`;

  out.push(section('7. ADDRESS FOR SERVICE OF APPLICATION IN INDIA'));
  out.push(table([
    row([cell('Name', { width: kw[0], bold: true }), cell(t(agent.fullName), { width: kw[1], bold: true })]),
    row([
      cell('Postal Address', { width: kw[0], bold: true }),
      cell(t(agent.addressForService), { width: kw[1], bold: true })
    ]),
    row([cell('Telephone No.', { width: kw[0], bold: true }), cell(' ', { width: kw[1], bold: true })]),
    row([cell('Mobile No.', { width: kw[0], bold: true }), cell(t(agent.mobile), { width: kw[1], bold: true })]),
    row([cell('Fax. No.', { width: kw[0], bold: true }), cell(' ', { width: kw[1], bold: true })]),
    row([cell('E-mail ID', { width: kw[0], bold: true }), cell(emailValue, { width: kw[1] })])
  ], kw));

  out.push(section('8. IN CASE OF APPLICATION CLAIMING PRIORITY OF APPLICATION FILED IN CONVENTION COUNTRY, PARTICULARS OF CONVENTION APPLICATION'));
  out.push(emptyGrid(['Country', 'Application Number', 'Filing Date', 'Name of the Applicant', 'Title of the Invention', 'IPC (as classified in the convention country)']));
  out.push(section('9. IN CASE OF PCT NATIONAL PHASE APPLICATION, PARTICULARS OF INTERNATIONAL APPLICATION FILED UNDER PATENT CO-OPERATION TREATY (PCT)'));
  out.push(emptyGrid(['International Application Number', 'International filing date']));
  out.push(section('10. IN CASE OF DIVISIONAL APPLICATION FILED UNDER SECTION 16, PARTICULARS OF ORIGINAL (FIRST) APPLICATION'));
  out.push(emptyGrid(['Original (first) application No.', 'Date of filing of original (first) application']));
  out.push(section('11. IN CASE OF PATENT OF ADDITION FILED UNDER SECTION 54, PARTICULARS OF MAIN APPLICATION OR PATENT'));
  out.push(emptyGrid(['Main Application/Patent Number', 'Date of filing of main application']));

  out.push(section('12. DECLARATIONS'));
  out.push(para('(i) Declaration by the inventor(s)', { bold: true, after: 40 }));
  out.push(para('(In case the applicant is an assignee: the inventor(s) may sign herein below or the applicant may upload the assignment or enclose the assignment with this application for patent or send the assignment by post/electronic transmission duly authenticated within the prescribed period).', { italics: true, size: 20 }));
  out.push(para('I / We, the above-named inventor(s) is/ are the true & first inventor(s) for this invention and declare that the applicant(s) herein is/ are my / our assignee or legal representative.'));
  const dated = longDate(now).plain;
  const sw = [PAGE_WIDTH / 3, PAGE_WIDTH / 3, PAGE_WIDTH - Math.floor(PAGE_WIDTH / 3) * 2];
  out.push(table(
    data.inventors.map((_, i) => row([
      cell(`Date ${dated}`, { width: sw[0] }),
      cell('', {
        width: sw[1], children: [
          para('Signature(s) of Inventor(s)', { after: 20 }),
          signatureParagraph(data.inventors[i].signatureImage, 150, 55, AlignmentType.LEFT) ?? para(' ', { before: 300, after: 20 })
        ]
      }),
      cell(`Name: ${inventorName(data.inventors[i]).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}`, { width: sw[2] })
    ])),
    sw
  ));
  out.push(para('(ii) Declaration by the applicant(s) in the convention country', { bold: true, before: 160, after: 40 }));
  out.push(para('(In case the applicant in India is different than the applicant in the convention country: the applicant in the convention country may sign herein below or applicant in India may upload the assignment from the applicant in the convention country or enclose the said assignment with this application for patent or send the assignment by post/electronic transmission duly authenticated within the prescribed period).', { italics: true, size: 20 }));
  out.push(para('I / We, the applicant(s) in the convention country declare that the applicant(s) herein is/ are my / our assignee or legal representative.'));
  out.push(para('(a) Date:      (b) Signature:      (c) Name:'));
  out.push(para('(iii) Declaration by the Applicant(s)', { bold: true, before: 160, after: 40 }));
  out.push(para('I/We, the applicant(s) hereby declare(s) that: -'));
  for (const [on, line] of [
    [false, 'I am/We are in possession of the above-mentioned invention.'],
    [true, 'The provisional/complete specification relating to the invention is filed with this application.'],
    [false, 'The invention as disclosed in the specification uses the biological material from India and the necessary permission from the competent authority shall be submitted by me /us before the grant of patent to me/us.'],
    [false, 'There is no lawful ground of objection(s) to the grant of the Patent to me/ us.'],
    [true, 'I am /We are the true & first inventor(s).'],
    [true, 'I am /We are the assignee or legal representative of true & first inventor(s).'],
    [false, 'The application or each of the applications, particulars of which are given in Paragraph-8, was the first application in convention country/countries in respect of my/our invention(s).'],
    [false, 'I/We claim the priority from the above-mentioned application(s) filed in convention country/countries and state that no application for protection in respect of the invention had been made in a convention country before that date by me/us or by any person from which I/We derive the title.'],
    [false, 'My/our application in India is based on international application under Patent Cooperation Treaty (PCT) as mentioned in Paragraph-9.'],
    [false, 'The application is divided out of my/our application particulars of which is given in Paragraph-10 and pray that this application may be treated as deemed to have been filed on ____________. under section 16 of the Act.'],
    [false, 'The said invention is an improvement in or modification of the invention particulars of which are given in Para-11.']
  ] as Array<[boolean, string]>) {
    out.push(para(`${box(on)} ${line}`, { after: 60, lineSpacing: 360 }));
  }

  out.push(section('13. FOLLOWING ARE THE ATTACHMENTS WITH THE APPLICATION'));
  const iw = [2400, 3600, 1500, PAGE_WIDTH - 7500];
  out.push(table([
    row([cell('Item', { width: iw[0], bold: true, shade: true }), cell('Details', { width: iw[1], bold: true, shade: true }), cell('Fee', { width: iw[2], bold: true, shade: true }), cell('Remarks', { width: iw[3], bold: true, shade: true })]),
    row([cell('Complete Specification', { width: iw[0] }), cell('No. of pages.', { width: iw[1] }), cell(' ', { width: iw[2] }), cell(' ', { width: iw[3] })]),
    row([cell('No. of Claim(s)', { width: iw[0] }), cell('No. of claims.        No. of pages.', { width: iw[1] }), cell(' ', { width: iw[2] }), cell(' ', { width: iw[3] })]),
    row([cell('Abstract', { width: iw[0] }), cell('No. of pages.', { width: iw[1] }), cell(' ', { width: iw[2] }), cell(' ', { width: iw[3] })]),
    row([cell('No. of Drawing(s)', { width: iw[0] }), cell('No. of drawings.        No. of pages.', { width: iw[1] }), cell(' ', { width: iw[2] }), cell(' ', { width: iw[3] })])
  ], iw));
  out.push(blank(60));
  for (const [on, line] of [
    [false, 'Complete specification (in conformation with the international application) / as amended before the International Preliminary Examination Authority (IPEA), as applicable (2 copies), No. of pages ______, No. of claims_________.'],
    [false, 'Sequence listing in electronic form'],
    [false, 'Drawings (in conformation with the international application)/as amended before the International Preliminary Examination Authority (IPEA), as applicable (2 copies), No. of sheets ___________'],
    [false, 'Priority document(s) or a request to retrieve the priority document(s) from DAS (Digital Access Service) if the applicant had already requested the office of first filing to make the priority document(s) available to DAS.'],
    [false, 'Translation of priority document/Specification/International Search Report/International Preliminary Report on Patentability.'],
    [true, 'Statement and Undertaking on Form 3'],
    [true, 'Declaration of inventorship on Form 5'],
    [true, 'Power of Authority']
  ] as Array<[boolean, string]>) {
    out.push(para(`${box(on)} ${line}`, { after: 40, lineSpacing: 360 }));
  }
  out.push(para(`Total fee Rs. ${1600}/-`, { before: 120 }));
  out.push(para('I/We hereby declare that to the best of my/our knowledge, information and belief the fact and matters stated herein are correct and I/We request that a patent may be granted to me/us for the said invention.'));
  out.push(para(dateLine(now)));
  out.push(...agentSignBlock(data, 'APPLICANT’S AGENT NAME AND SIGN'));
  out.push(...addressee(CONTROLLER));
  return out;
}

function buildForm3(data: CaseFormData, now: Date): FileChild[] {
  const out: FileChild[] = [
    ...formHeader(3, ['THE PATENTS ACT, 1970', '(39 OF 1970)', 'and', 'THE PATENTS RULES, 2003'], 'STATEMENT AND UNDERTAKING UNDER SECTION 8', '(See section 8; Rule 12)'),
    section('1. APPLICANT(S)'),
    ...applicantRows(data),
    blank(60),
    para(`I/We, ${applicantNamesText(data)}, the applicant(s) hereby declare(s):-`, { align: AlignmentType.JUSTIFIED }),
    para('(i) that I/We have not made any application for the same/substantially the same invention outside India.', { align: AlignmentType.JUSTIFIED }),
    para('(ii) that I/We who have made this application No ____________ dated ____________ alone/jointly with ____________ have made for the same/substantially the same invention, application(s) for patent in the other countries, the particulars of which are given below:', { align: AlignmentType.JUSTIFIED }),
    section('2. PARTICULARS OF CORRESPONDING APPLICATIONS FILED OUTSIDE INDIA', { align: AlignmentType.JUSTIFIED })
  ];
  const w = [1700, 1500, 1500, 1700, 1700, PAGE_WIDTH - 8100];
  out.push(table([
    row(['Name of Country', 'Date of Application', 'Application No', 'Status of Application', 'Date of Publication / Publication No.', 'Date of Grant / Grant No.'].map((h, i) => cell(h, { width: w[i], bold: true, shade: true }))),
    row(w.map((x) => cell(' ', { width: x })))
  ], w));
  out.push(
    section('3. NAME AND ADDRESS OF THE ASSIGNEE', { align: AlignmentType.JUSTIFIED }),
    para('(iii) that the rights in the application(s) has/have been assigned to ____________________.', { align: AlignmentType.JUSTIFIED }),
    para('that I/We undertake that up to the date of grant of the patent by the Controller, I/We would keep him informed in writing the details regarding corresponding applications for patents filed outside India within six months from the date of filing of such application.', { align: AlignmentType.JUSTIFIED }),
    para(dateLine(now), { before: 120 }),
    section('4. To be signed by the applicant or his authorized registered patent agent.'),
    ...agentSignBlock(data, 'Name and Sign of the Applicant’s Agent'),
    ...addressee(CONTROLLER)
  );
  return out;
}

function buildForm5(data: CaseFormData, now: Date): FileChild[] {
  const out: FileChild[] = [
    ...formHeader(5, ACT, 'DECLARATION AS TO INVENTORSHIP', '[See Section 10(6) and rule 13 (6)]'),
    section('1. APPLICANT(S)'),
    ...applicantRows(data),
    section('2. INVENTOR(S)')
  ];
  const parties = inventorParties(data);
  const w = [700, 2200, PAGE_WIDTH - 2900];
  if (parties.length === 0) {
    out.push(table([row([cell('A)', { width: w[0], bold: true }), cell('NAME:', { width: w[1], bold: true }), cell(' ', { width: w[2] })])], w));
  }
  parties.forEach((p, i) => {
    out.push(table([
      row([cell('A)', { width: w[0], bold: true }), cell('NAME:', { width: w[1], bold: true }), cell(p.name, { width: w[2] })]),
      row([cell('B)', { width: w[0], bold: true }), cell('NATIONALITY:', { width: w[1], bold: true }), cell(p.nationality, { width: w[2] })]),
      row([cell('C)', { width: w[0], bold: true }), cell('ADDRESS:', { width: w[1], bold: true }), cell(p.address, { width: w[2] })])
    ], w));
    if (i < parties.length - 1) out.push(blank(60));
  });
  out.push(
    section('3. DECLARATION TO BE GIVEN WHEN THE APPLICATION IN INDIA IS FILED BY THE APPLICANT(S) IN THE CONVENTION COUNTRY: -', { align: AlignmentType.JUSTIFIED }),
    para('We the applicant(s) in the convention country hereby declare that our right to apply for a patent in India is by way of assignment from the true and first inventor(s).', { align: AlignmentType.JUSTIFIED }),
    para(dateLine(now)),
    ...agentSignBlock(data, 'Name and Sign of the Applicant’s Agent', false),
    section('4. STATEMENT (to be signed by the additional inventor(s) not mentioned in the application form)', { strike: true, align: AlignmentType.JUSTIFIED }),
    para('I/We assent to the invention referred to in the above declaration, being included in the complete specification filed in pursuance of the stated application.', { strike: true, align: AlignmentType.JUSTIFIED }),
    para('Dated this ……. day of ………..……, 20', { strike: true }),
    ...addressee(CONTROLLER)
  );
  return out;
}

function buildForm9(data: CaseFormData, now: Date): FileChild[] {
  const number = t(data.applicationNumber) || '__________________';
  const date = shortDate(data.filingDate) || '_______________';
  return [
    ...formHeader(9, ['THE PATENTS ACT, 1970 (39 OF 1970)', '&', 'PATENTS RULES, 2003'], 'REQUEST FOR PUBLICATION', '[Section 11 A (2); Rule 24-A]'),
    para('We,'),
    ...applicantRows(data),
    blank(60),
    para(`hereby request for early publication of our application for Patent Application No. ${number} dated ${date} under section 11-A (2) of the Act.`),
    para(dateLine(now), { before: 120 }),
    ...agentSignBlock(data, 'Name and Sign of the Applicant’s Agent'),
    ...addressee(['THE CONTROLLER OF PATENTS,', 'Office of the Controller General of Patents, Baudhik Sampada Bhavan,', 'MUMBAI / KOLKATA / DELHI / CHENNAI'])
  ];
}

function buildForm18(data: CaseFormData, now: Date): FileChild[] {
  const number = t(data.applicationNumber) || '__________';
  const date = shortDate(data.filingDate) || '________________';
  const agent = data.agent;

  const spacing15 = { line: 360, after: 80 };

  return [
    ...formHeader(
      18,
      ['THE PATENTS ACT 1970', '(39 of 1970)', '&', 'The Patent Rules, 2003'],
      'REQUEST/EXPRESS REQUEST FOR EXAMINATION OF APPLICATION FOR PATENT',
      '[Section 11-B & Rules 20(4)(ii), 24-B(1)(i)]'
    ),
    table(
      [
        row([
          cell('', {
            width: PAGE_WIDTH,
            lines: [
              '(FOR OFFICE USE ONLY)',
              'RQ. No:',
              'Filing Date:',
              'Amount of Fee Paid:          CBR No:',
              'Signature:'
            ]
          })
        ])
      ],
      [PAGE_WIDTH]
    ),
    section('1. APPLICANT(S)', { align: AlignmentType.JUSTIFIED }),
    ...applicantRows(data),
    section('2. STATEMENT IN CASE OF REQUEST FOR EXAMINATION MADE BY THE APPLICANT(S)', {
      align: AlignmentType.JUSTIFIED
    }),
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: spacing15,
      children: [
        run('I/We, '),
        run(applicantNamesText(data), { bold: true, underline: true }),
        run(`, hereby request that our application for Patent No. ${number}, filed on ${date} for the invention titled `),
        run(titleQuoted(data), { bold: true, underline: true }),
        run(' shall be examined under Sections 12 and 13 of the Act.')
      ]
    }),
    para('OR', { align: AlignmentType.CENTER, bold: true }),
    para(
      'I/We hereby make an express request that my/our application for patent no. __________ filed on __________ based on Patent Cooperation Treaty (PCT) application no. __________ dated __________ made in __________ country shall be examined under section 12 and 13 of the Act, immediately without waiting for the expiry of 31 months as specified in rule 20(4)(ii).',
      { align: AlignmentType.JUSTIFIED, strike: true }
    ),
    section('3. STATEMENT IN CASE OF REQUEST FOR EXAMINATION MADE BY ANY OTHER INTERESTED PERSON', {
      align: AlignmentType.JUSTIFIED
    }),
    para(
      'I/We the interested person request for the examination of the application no. __________ dated __________ filed by the applicant __________ titled __________ under sections 12 and 13 of the Act.',
      { align: AlignmentType.JUSTIFIED }
    ),
    para(
      'As an evidence of my/our interest in the application for patent following documents are submitted.',
      { align: AlignmentType.JUSTIFIED }
    ),
    para('(a) ____________', { align: AlignmentType.JUSTIFIED }),
    section('4. ADDRESS FOR SERVICE IN INDIA:', { align: AlignmentType.JUSTIFIED }),
    ...t(agent.addressForService)
      .split(/\r?\n/)
      .filter(Boolean)
      .map(
        (line) =>
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { line: 360, after: 40 },
            children: [run(line, { bold: true, underline: true })]
          })
      ),
    new Paragraph({
      spacing: { line: 360, after: 40 },
      children: [
        run('Mobile No.:', { bold: true }),
        run(` ${t(agent.mobile)}`)
      ]
    }),
    ...t(agent.email)
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map(
        (mail, idx) =>
          new Paragraph({
            spacing: { line: 360, after: 40 },
            children: [
              ...(idx === 0 ? [run('Email: - ', { bold: true })] : [run('          ')]),
              run(mail, { underline: true })
            ]
          })
      ),
    para(dateLine(now), { before: 120 }),
    ...agentSignBlock(data, 'Name and Sign of the Applicant’s Agent'),
    ...addressee(['The Controller of Patents,', 'The Patent Office', 'At Mumbai/Delhi/Chennai/Kolkata'])
  ];
}

function textParagraphs(text: string | null | undefined, o: ParaOptions = {}): Paragraph[] {
  const clean = t(text);
  if (!clean) return [para(' ', o)];
  return clean
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .map((line) => para(line || ' ', { align: AlignmentType.JUSTIFIED, after: 80, ...o }));
}

function form2DateAndSignatures(data: CaseFormData, now: Date): FileChild[] {
  const l = longDate(now);
  const sigPara = signatureParagraph(data.signature, 170, 65, AlignmentType.RIGHT);
  const leftWidth = Math.round(PAGE_WIDTH * 0.56);
  const rightWidth = PAGE_WIDTH - leftWidth;
  return [
    table([
      row([
        cell('', {
          width: leftWidth,
          borders: false,
          children: [
            para('DATE AND SIGNATURES', { bold: true, before: 0, after: 40 }),
            para(`Dated this ${l.dayOrdinal} day of ${l.month} ${l.year}.`, { bold: true, before: 0, after: 20 })
          ]
        }),
        cell('', {
          width: rightWidth,
          borders: false,
          children: sigPara ? [sigPara] : [para(' ', { after: 20 })]
        })
      ])
    ], [leftWidth, rightWidth])
  ];
}

function formatForm2Claims(claimsText: string | null | undefined): Paragraph[] {
  const clean = t(claimsText);
  if (!clean) return [para(' ')];
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: Paragraph[] = [];
  for (const line of lines) {
    const claimMatch = /^(\[CLAIM-\d+\])\s*(.*)$/i.exec(line);
    if (claimMatch) {
      out.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { before: out.length > 0 ? 160 : 40, after: 60, line: 360 },
          children: [
            run(claimMatch[1].toUpperCase(), { bold: true }),
            ...(claimMatch[2] ? [run(`  ${claimMatch[2]}`)] : [])
          ]
        })
      );
      continue;
    }
    const subMatch = /^([IVXLCDM]+\.)\s+(.*)$/i.exec(line);
    if (subMatch) {
      out.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          indent: { left: 720, hanging: 360 },
          spacing: { before: 20, after: 60, line: 360 },
          children: [
            run(`${subMatch[1].toUpperCase()}\t`),
            run(subMatch[2])
          ]
        })
      );
      continue;
    }
    out.push(para(line, { align: AlignmentType.JUSTIFIED, after: 60 }));
  }
  return out;
}

function buildForm2Sections(data: CaseFormData, now: Date): DocumentSectionInput[] {
  const f2 = data.form2;
  const rawTitle = t(f2?.title ?? data.title);
  const upperTitle = rawTitle.toUpperCase();
  const applicants = applicantParties(data);

  const labelW = 2000;
  const valW = PAGE_WIDTH - labelW;
  const applicantInnerRows: TableRow[] = [];
  applicants.forEach((a, idx) => {
    const nat = a.nationality ? (/^an?\s+/i.test(a.nationality) ? a.nationality : `AN ${a.nationality}`) : ' ';
    applicantInnerRows.push(
      row([cell('NAME:', { width: labelW, bold: true, borders: false }), cell(a.name || ' ', { width: valW - 200, borders: false })]),
      row([cell('NATIONALITY:', { width: labelW, bold: true, borders: false }), cell(nat, { width: valW - 200, borders: false })]),
      row([cell('ADDRESS:', { width: labelW, bold: true, borders: false }), cell(a.address || ' ', { width: valW - 200, borders: false })])
    );
    if (idx < applicants.length - 1) {
      applicantInnerRows.push(row([cell(' ', { width: labelW, borders: false }), cell(' ', { width: valW - 200, borders: false })]));
    }
  });
  const applicantInnerTable = new Table({
    width: { size: PAGE_WIDTH - 200, type: WidthType.DXA },
    columnWidths: [labelW, valW - 200],
    rows: applicantInnerRows
  });

  const coverTable = table([
    row([
      cell('', {
        width: PAGE_WIDTH,
        children: [
          center('FORM 2', { bold: true, size: 24, before: 80, after: 40 }),
          center('THE PATENT ACT 1970', { after: 20 }),
          center('(39 OF 1970)', { after: 20 }),
          center('&', { after: 20 }),
          center('THE PATENTS RULES, 2003', { after: 40 }),
          center('COMPLETE SPECIFICATION', { bold: true, after: 20 }),
          center('(SEE SECTION 10 AND RULE 13)', { after: 120 })
        ]
      })
    ]),
    row([
      cell('', {
        width: PAGE_WIDTH,
        children: [
          new Paragraph({
            spacing: { before: 40, after: 80, line: 360 },
            children: [
              run('1.  TITLE OF THE INVENTION: ', { bold: true }),
              run(upperTitle ? `“${upperTitle}”` : '“____________________”')
            ]
          })
        ]
      })
    ]),
    row([
      new TableCell({
        width: { size: PAGE_WIDTH, type: WidthType.DXA },
        margins: { top: 80, bottom: 80, left: 100, right: 100 },
        children: [
          para('2.  APPLICANTS:', { bold: true, after: 60 }),
          applicantInnerTable
        ]
      })
    ]),
    row([
      cell('', {
        width: PAGE_WIDTH,
        children: [
          para('3.  PREAMBLE TO THE DESCRIPTION:', { bold: true, after: 40 }),
          center('The following specification particularly describes the invention and the manner in which it is to be performed.', { after: 80 })
        ]
      })
    ])
  ], [PAGE_WIDTH]);

  // Section 1: Cover page (no line numbers)
  const coverChildren: FileChild[] = [coverTable];

  // Section 2: Specification body (line numbers starting at 5 on each page)
  const bodyChildren: FileChild[] = [
    para('TITLE', { bold: true, size: 24, after: 40 }),
    para(upperTitle || '____________________', { after: 160 }),
    section('TECHNICAL FIELD'),
    ...textParagraphs(f2?.technicalField),
    section('BACKGROUND'),
    ...textParagraphs(f2?.background),
    section('SUMMARY'),
    ...textParagraphs(f2?.summary),
    ...(t(f2?.briefDescriptionOfDrawings) || (f2?.drawings?.length ?? 0) > 0
      ? [section('BRIEF DESCRIPTION OF THE DRAWINGS'), ...textParagraphs(f2?.briefDescriptionOfDrawings)]
      : []),
    section('DETAILED DESCRIPTION'),
    ...textParagraphs(f2?.detailedDescription)
  ];

  // Section 3: Claims, Abstract, and Drawings (no line numbers)
  const tailChildren: FileChild[] = [
    section('CLAIMS:', { before: 0 }),
    ...formatForm2Claims(f2?.claims),
    blank(160),
    ...form2DateAndSignatures(data, now),
    pageBreak(),
    para('ABSTRACT', { bold: true, size: 24, after: 80 }),
    ...(upperTitle ? [para(upperTitle, { bold: true, after: 120 })] : []),
    ...textParagraphs(f2?.abstract)
  ];

  // Drawing sheets (1 figure per page)
  const drawings = f2?.drawings ?? [];
  const totalSheets = String(drawings.length).padStart(2, '0');
  const halfW = Math.floor(PAGE_WIDTH / 2);
  drawings.forEach((drawing, idx) => {
    const sheetNo = String(idx + 1).padStart(2, '0');
    tailChildren.push(pageBreak());
    tailChildren.push(
      table([
        row([
          cell('', {
            width: halfW,
            borders: false,
            children: [para('PARUL UNIVERSITY', { bold: true, after: 20 })]
          }),
          cell('', {
            width: PAGE_WIDTH - halfW,
            borders: false,
            children: [
              para(`SHEET NO.      : ${sheetNo}`, { bold: true, align: AlignmentType.RIGHT, after: 20 }),
              para(`NO. OF SHEETS  : ${totalSheets}`, { bold: true, align: AlignmentType.RIGHT, after: 20 })
            ]
          })
        ])
      ], [halfW, PAGE_WIDTH - halfW])
    );

    const imgPara = signatureParagraph({ dataBase64: drawing.dataBase64 }, 540, 560, AlignmentType.CENTER);
    if (imgPara) {
      tailChildren.push(blank(120), imgPara, blank(80));
    } else {
      tailChildren.push(blank(400));
    }
    tailChildren.push(center(t(drawing.figureLabel) || `Figure ${idx + 1}`, { bold: true, after: 200 }));
    tailChildren.push(...form2DateAndSignatures(data, now));
  });

  return [
    { children: coverChildren, lineNumbers: false },
    { children: bodyChildren, lineNumbers: true },
    { children: tailChildren, lineNumbers: false }
  ];
}

function buildForm26(data: CaseFormData, now: Date): FileChild[] {
  const out: FileChild[] = [];
  if (data.form26?.stampPaper?.dataBase64) {
    const stampImg = signatureParagraph({ dataBase64: data.form26.stampPaper.dataBase64 }, 540, 740, AlignmentType.CENTER);
    if (stampImg) {
      out.push(stampImg, pageBreak());
    }
  }

  const applicants = applicantParties(data);
  const w = [3200, 1800, PAGE_WIDTH - 5000];
  const applicantTable = table(
    [
      row([
        cell('APPLICANT(S)', { width: w[0], bold: true, align: AlignmentType.CENTER }),
        cell('NATIONALITY', { width: w[1], bold: true, align: AlignmentType.CENTER }),
        cell('ADDRESS OF THE APPLICANT', { width: w[2], bold: true, align: AlignmentType.CENTER })
      ]),
      ...applicants.map((a) =>
        row([
          cell(a.name, { width: w[0], align: AlignmentType.CENTER }),
          cell(a.nationality, { width: w[1], align: AlignmentType.CENTER }),
          cell(a.address, { width: w[2], align: AlignmentType.CENTER })
        ])
      )
    ],
    w
  );

  const agentName = t(data.agent.fullName) || 'PARIKH MAULESH HITESHBHAI';
  const agentReg = t(data.agent.registrationNumber) || 'IN/PA-4465';
  const agentAddr =
    t(data.agent.addressForService) ||
    'Mr Maulesh H Parikh, RDC IPR CELL, PIMSR (Medical Building) Parul University, P.O., Limda Village, Waghodia Road, 391760 Vadodara and VRAJRAJ IP – (COPYRIGHT HUB), C-33 Meghdoot Society, Behind Mehta Girls Hostel, Vrundavan Char Rasta, Waghodia Road, Vadodara, Gujarat, INDIA';

  out.push(
    center('Neither Legalization nor Notarization Required', { bold: true, size: 18, after: 140 }),
    center('FORM-26', { bold: true, size: 22, after: 40 }),
    center('THE PATENTS ACT, 1970', { size: 20, after: 40 }),
    center('(39 of 1970)', { size: 20, after: 40 }),
    center('AND', { size: 20, after: 40 }),
    center('THE PATENTS RULES, 2003', { size: 20, after: 60 }),
    center('FORM FOR AUTHORISATION OF A PATENT AGENT/OR ANY PERSON IN A MATTER OR PROCEEDING UNDER THE ACT', {
      bold: true,
      size: 20,
      after: 40
    }),
    center('(See Sections 127 and 132; Rule 135)', { size: 20, after: 140 }),
    para('We,', { after: 120 }),
    applicantTable,
    blank(140),
    para(
      `hereby authorize ${agentName} (${agentReg}), Registered Patent Agents; having an address, ${agentAddr}`,
      { align: AlignmentType.JUSTIFIED, after: 140 }
    ),
    para(
      'To act on my/our behalf in connection with do all acts, deeds and things in connection with and incidental to filing and prosecution of Indian Patent Applications before the Controller of Patents or the Government of India, in all matters connected with THE PATENTS ACT, 1970 proceedings, applications, petitions, oppositions and rectifications, notices, request for renewal maintenance, petitions of registrations of any',
      { align: AlignmentType.JUSTIFIED, after: 140 }
    ),
    para(
      'license, mortgage, assignment transfer or other interest in respect thereof, restoration of patent, or change in name, address or address for service, and in general to do all acts or things (including appointment of a substitute or substitutes) as the said Agent(s) may deem necessary or expedient and request that all notices, requisitions and communications relating thereto may be sent to such person at the above address unless otherwise specified.',
      { align: AlignmentType.JUSTIFIED, after: 120 }
    ),
    pageBreak(),
    center('Neither Legalization nor Notarization Required', { bold: true, size: 18, after: 140 }),
    para('We, hereby revoke all previous authorizations, if any, in respect of same matter or proceeding.', { after: 120 }),
    para('We, hereby assent to the action already taken by the said person in the above matter.', { after: 120 }),
    para(dateLine(now), { after: 160 }),
    para("Applicant's Sign", { bold: true, after: 120 })
  );

  for (const a of applicants) {
    const isPu = a.name.toLowerCase().includes('parul university');
    if (isPu && data.form26?.puSignature?.dataBase64) {
      const puSig = signatureParagraph({ dataBase64: data.form26.puSignature.dataBase64 }, 140, 48, AlignmentType.LEFT);
      if (puSig) out.push(puSig);
      out.push(para(t(data.form26?.puSignatoryName) || 'Geetika Madan', { bold: true, after: 30 }));
    }
    out.push(para(a.name, { bold: true, after: 100 }));
  }

  out.push(blank(140));
  const agentSign = signatureParagraph(data.signature, 150, 50, AlignmentType.RIGHT);
  out.push(
    para('Approved By,', { bold: true, align: AlignmentType.RIGHT, after: 80 }),
    ...(agentSign ? [agentSign] : []),
    para(`Name: - ${t(data.agent.fullName) || 'Maulesh H Parikh'}`, { align: AlignmentType.RIGHT, after: 40 }),
    para(`Applicant's Agent (${agentReg})`, { align: AlignmentType.RIGHT, after: 140 }),
    para('To', { after: 20 }),
    para('The Controller of Patents,', { after: 20 }),
    para('The Patent Office', { after: 20 }),
    para('at MUMBAI/NEW DELHI/ KOLKATA/CHENNAI', { after: 20 })
  );

  return out;
}

const BUILDERS: Record<Exclude<FormNumber, 2>, (data: CaseFormData, now: Date) => FileChild[]> = {
  1: buildForm1, 3: buildForm3, 5: buildForm5, 9: buildForm9, 18: buildForm18, 26: buildForm26
};

export async function buildFormDocx(form: FormNumber, data: CaseFormData, now: Date = new Date()): Promise<Buffer> {
  const doc = form === 2
    ? makeSectionedDocument('Form 2', buildForm2Sections(data, now), { pageNumbers: true })
    : makeDocument(`Form ${form}`, BUILDERS[form](data, now));
  return Packer.toBuffer(doc);
}

export async function buildForm26Pdf(data: CaseFormData, now: Date = new Date()): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (data.form26?.stampPaper?.dataBase64) {
      try {
        const stampBuf = Buffer.from(data.form26.stampPaper.dataBase64, 'base64');
        doc.image(stampBuf, 24, 24, { fit: [547, 794], align: 'center', valign: 'center' });
        doc.addPage();
      } catch {
        // Ignore invalid image bytes
      }
    }

    const headerRule = () => {
      doc.font('Times-Bold').fontSize(9).text('Neither Legalization nor Notarization Required', { align: 'center' });
      doc.moveTo(50, doc.y + 3).lineTo(545, doc.y + 3).lineWidth(1).stroke();
      doc.moveDown(1);
    };

    headerRule();
    doc.font('Times-Bold').fontSize(12).text('FORM-26', { align: 'center' });
    doc.font('Times-Roman').fontSize(11).text('THE PATENTS ACT, 1970', { align: 'center' });
    doc.text('(39 of 1970)', { align: 'center' });
    doc.text('AND', { align: 'center' });
    doc.text('THE PATENTS RULES, 2003', { align: 'center' });
    doc.moveDown(0.3);
    doc.font('Times-Bold').fontSize(11).text(
      'FORM FOR AUTHORISATION OF A PATENT AGENT/OR ANY PERSON IN A MATTER OR PROCEEDING UNDER THE ACT',
      { align: 'center' }
    );
    doc.font('Times-Roman').fontSize(11).text('(See Sections 127 and 132; Rule 135)', { align: 'center' });
    doc.moveDown(0.8);
    doc.text('We,', { align: 'left' });
    doc.moveDown(0.6);

    const applicants = applicantParties(data);
    const colX = [50, 220, 320];
    const colW = [170, 100, 225];
    const drawRow = (cols: string[], bold: boolean) => {
      doc.font(bold ? 'Times-Bold' : 'Times-Roman').fontSize(10);
      const heights = cols.map((c, idx) => doc.heightOfString(c, { width: colW[idx] - 12 }));
      const rowH = Math.max(...heights, 18) + 12;
      const y = doc.y;
      cols.forEach((c, idx) => {
        doc.rect(colX[idx], y, colW[idx], rowH).stroke();
        doc.text(c, colX[idx] + 6, y + 6, { width: colW[idx] - 12, align: 'center' });
      });
      doc.y = y + rowH;
    };

    drawRow(['APPLICANT(S)', 'NATIONALITY', 'ADDRESS OF THE APPLICANT'], true);
    for (const a of applicants) {
      drawRow([a.name, a.nationality, a.address], false);
    }

    doc.x = 50;
    doc.moveDown(1);
    const agentName = t(data.agent.fullName) || 'PARIKH MAULESH HITESHBHAI';
    const agentReg = t(data.agent.registrationNumber) || 'IN/PA-4465';
    const agentAddr =
      t(data.agent.addressForService) ||
      'Mr Maulesh H Parikh, RDC IPR CELL, PIMSR (Medical Building) Parul University, P.O., Limda Village, Waghodia Road, 391760 Vadodara and VRAJRAJ IP – (COPYRIGHT HUB), C-33 Meghdoot Society, Behind Mehta Girls Hostel, Vrundavan Char Rasta, Waghodia Road, Vadodara, Gujarat, INDIA';

    doc.font('Times-Roman').fontSize(11).text(
      `hereby authorize ${agentName} (${agentReg}), Registered Patent Agents; having an address, ${agentAddr}`,
      50,
      doc.y,
      { width: 495, align: 'justify', lineGap: 3 }
    );
    doc.moveDown(0.7);
    doc.text(
      'To act on my/our behalf in connection with do all acts, deeds and things in connection with and incidental to filing and prosecution of Indian Patent Applications before the Controller of Patents or the Government of India, in all matters connected with THE PATENTS ACT, 1970 proceedings, applications, petitions, oppositions and rectifications, notices, request for renewal maintenance, petitions of registrations of any',
      50,
      doc.y,
      { width: 495, align: 'justify', lineGap: 3 }
    );
    doc.moveDown(0.7);
    doc.text(
      'license, mortgage, assignment transfer or other interest in respect thereof, restoration of patent, or change in name, address or address for service, and in general to do all acts or things (including appointment of a substitute or substitutes) as the said Agent(s) may deem necessary or expedient and request that all notices, requisitions and communications relating thereto may be sent to such person at the above address unless otherwise specified.',
      50,
      doc.y,
      { width: 495, align: 'justify', lineGap: 3 }
    );

    doc.moveDown(0.7);
    doc.font('Times-Roman').fontSize(11);
    doc.text('We, hereby revoke all previous authorizations, if any, in respect of same matter or proceeding.', 50, doc.y, { width: 495 });
    doc.moveDown(0.6);
    doc.text('We, hereby assent to the action already taken by the said person in the above matter.');
    doc.moveDown(0.6);
    doc.text(dateLine(now));
    doc.moveDown(1.5);
    doc.font('Times-Bold').text("Applicant's Sign");
    doc.moveDown(0.8);

    for (let i = 0; i < applicants.length; i += 2) {
      const pair = applicants.slice(i, i + 2);
      const rowTopY = doc.y;
      let maxRowBottom = rowTopY;

      pair.forEach((a, colIdx) => {
        const colXPos = colIdx === 0 ? 50 : 300;
        const isPu = a.name.toLowerCase().includes('parul university');
        const sigData = isPu
          ? data.form26?.puSignature?.dataBase64
          : data.form26?.applicantSignatures?.[a.name]?.dataBase64;
        const rowHasAnySig = pair.some((p) => {
          const pIsPu = p.name.toLowerCase().includes('parul university');
          return pIsPu
            ? Boolean(data.form26?.puSignature?.dataBase64)
            : Boolean(data.form26?.applicantSignatures?.[p.name]?.dataBase64);
        });
        let curY = rowTopY;
        if (sigData) {
          try {
            const sigBuf = Buffer.from(sigData, 'base64');
            doc.image(sigBuf, colXPos, curY, { fit: [160, 60] });
            curY += 68;
          } catch {
            // Ignore invalid image bytes
          }
        } else if (rowHasAnySig) {
          curY += 68;
        }
        doc.font('Times-Bold').text(isPu ? 'PARUL UNIVERSITY' : a.name, colXPos, curY, { width: 230 });
        maxRowBottom = Math.max(maxRowBottom, doc.y + 8);
      });

      doc.y = maxRowBottom;
    }

    doc.moveDown(1);
    doc.font('Times-Bold').text('Approved By,', 50, doc.y, { width: 495, align: 'right' });
    if (data.signature?.dataBase64) {
      try {
        const agentBuf = Buffer.from(data.signature.dataBase64, 'base64');
        const sigY = doc.y + 4;
        doc.image(agentBuf, 395, sigY, { fit: [150, 55] });
        doc.y = sigY + 62;
      } catch {
        // Ignore invalid image bytes
      }
    }
    doc.font('Times-Roman').text(`Name: - ${t(data.agent.fullName) || 'Maulesh H Parikh'}`, 50, doc.y, { width: 495, align: 'right' });
    doc.text(`Applicant's Agent (${agentReg})`, 50, doc.y, { width: 495, align: 'right' });

    doc.moveDown(1);
    doc.text('To', 50);
    doc.text('The Controller of Patents,', 50);
    doc.text('The Patent Office', 50);
    doc.text('at MUMBAI/NEW DELHI/ KOLKATA/CHENNAI', 50);

    doc.end();
  });
}

export function readinessForAll(data: CaseFormData): FormReadiness[] {
  return FORM_NUMBERS.map((n) => checkForm(n, data));
}

export function formFileName(form: FormNumber, data: CaseFormData): string {
  const ref = (data.trackingNumber ?? 'case').replace(/[^A-Za-z0-9._-]+/g, '-');
  return `Form-${String(form).padStart(2, '0')}_${ref}.docx`;
}
