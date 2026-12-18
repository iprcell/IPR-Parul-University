import { AlignmentType, Packer, Paragraph, Table, TableCell, TableRow, WidthType, VerticalAlign, type FileChild } from 'docx';
import {
  addressee, agentSignBlock, blank, box, cell, dateLine, formHeader, labelRows, longDate, makeDocument, mixed,
  PAGE_WIDTH, para, row, run, shortDate, signatureParagraph, table, tick, type ParaOptions
} from './docx-kit.js';
import {
  applicantParty, checkForm, FORM_NUMBERS, inventorParties, inventorName, type CaseFormData, type FormNumber, type FormReadiness, type Party
} from './model.js';

const ACT = ['THE PATENTS ACT, 1970', '(39 of 1970)', '&', 'THE PATENTS RULES, 2003'];
const OFFICE_LINES = ['Mumbai / Chennai / Delhi / Kolkata'];
const CONTROLLER = ['The Controller of Patents', 'The Indian Patent Office,', `At ${OFFICE_LINES[0]}`];

const t = (v: string | null | undefined) => (v ?? '').trim();

function applicantRows(data: CaseFormData) {
  const a = applicantParty(data);
  return labelRows([
    ['a)', 'NAME:', a.name],
    ['b)', 'NATIONALITY:', a.nationality],
    ['c)', 'ADDRESS:', a.address]
  ]);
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
  const applicant = applicantParty(data);
  const instituteStreet = applicant.street;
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
  out.push(...personTable('Address of the Applicant', [{ party: applicant, street: instituteStreet }]));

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
  const a = applicantParty(data);
  const out: FileChild[] = [
    ...formHeader(3, ['THE PATENTS ACT, 1970', '(39 OF 1970)', 'and', 'THE PATENTS RULES, 2003'], 'STATEMENT AND UNDERTAKING UNDER SECTION 8', '(See section 8; Rule 12)'),
    section('1. APPLICANT(S)'),
    applicantRows(data),
    blank(60),
    para(`I/We, ${a.name || '____________________'}, the applicant(s) hereby declare(s):-`, { align: AlignmentType.JUSTIFIED }),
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
    applicantRows(data),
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
    applicantRows(data),
    blank(60),
    para(`hereby request for early publication of our application for Patent Application No. ${number} dated ${date} under section 11-A (2) of the Act.`),
    para(dateLine(now), { before: 120 }),
    ...agentSignBlock(data, 'Name and Sign of the Applicant’s Agent'),
    ...addressee(['THE CONTROLLER OF PATENTS,', 'Office of the Controller General of Patents, Baudhik Sampada Bhavan,', 'MUMBAI / KOLKATA / DELHI / CHENNAI'])
  ];
}

function buildForm18(data: CaseFormData, now: Date): FileChild[] {
  const a = applicantParty(data);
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
    applicantRows(data),
    section('2. STATEMENT IN CASE OF REQUEST FOR EXAMINATION MADE BY THE APPLICANT(S)', {
      align: AlignmentType.JUSTIFIED
    }),
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: spacing15,
      children: [
        run('I/We, '),
        run(a.name || '____________________', { bold: true, underline: true }),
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

const BUILDERS: Record<FormNumber, (data: CaseFormData, now: Date) => FileChild[]> = {
  1: buildForm1, 3: buildForm3, 5: buildForm5, 9: buildForm9, 18: buildForm18
};

export async function buildFormDocx(form: FormNumber, data: CaseFormData, now: Date = new Date()): Promise<Buffer> {
  const doc = makeDocument(`Form ${form}`, BUILDERS[form](data, now));
  return Packer.toBuffer(doc);
}

export function readinessForAll(data: CaseFormData): FormReadiness[] {
  return FORM_NUMBERS.map((n) => checkForm(n, data));
}

export function formFileName(form: FormNumber, data: CaseFormData): string {
  const ref = (data.trackingNumber ?? 'case').replace(/[^A-Za-z0-9._-]+/g, '-');
  return `Form-${String(form).padStart(2, '0')}_${ref}.docx`;
}
