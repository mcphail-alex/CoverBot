import AdmZip from 'adm-zip';
import { DOMParser } from '@xmldom/xmldom';
import { readResumeTemplate } from './resumeTemplate';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const wrap = (paragraphs: string) =>
  `<w:tbl><w:tr><w:tc>${paragraphs}</w:tc></w:tr></w:tbl>`;
const heading = (name: string, indent: number) =>
  `<w:p><w:pPr><w:pStyle w:val="Heading2"/><w:spacing w:after="18"/><w:ind w:left="${indent}" w:right="-450"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="17"/></w:rPr><w:t>${name}</w:t></w:r></w:p>`;
const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

it.each([
  { indents: [630, 90, 90, 90], expected: 90 },
  { indents: [630, 90, 315, 90], expected: 630 },
])(
  'aligns a lone project title outlier, but preserves mixed layouts ($indents)',
  ({ indents, expected }) => {
    const zip = new AdmZip();
    zip.addFile(
      'word/document.xml',
      Buffer.from(`
      <w:document xmlns:w="${WORD}"><w:body>
        ${paragraph('Experience')}${heading('Engineer at Acme', 630)}
        ${paragraph('• First accomplishment.')}${paragraph('• Second accomplishment.')}
        ${paragraph('Open Source Projects')}
        ${wrap(wrap(heading('Project A', indents[0])) + paragraph('• First project accomplishment.'))}
        ${indents
          .slice(1)
          .map(
            (indent, i) =>
              wrap(heading(`Project ${i + 2}`, indent)) +
              paragraph(`• Project accomplishment ${i + 2}.`),
          )
          .join('')}
        ${paragraph('Education')}
        <w:sectPr><w:pgMar w:top="90" w:bottom="270"/></w:sectPr>
      </w:body></w:document>
    `),
    );
    const template = readResumeTemplate(zip.toBuffer());
    const rendered = template.render(
      new Map(template.groups.map(({ id, bullets }) => [id, bullets])),
    );
    expect(readResumeTemplate(rendered).groups).toEqual(template.groups);
    const xml = new AdmZip(rendered).readAsText('word/document.xml');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const headings = Array.from(doc.getElementsByTagNameNS(WORD, 'p')).filter(
      (p) => p.getElementsByTagNameNS(WORD, 'pStyle').length,
    );
    const indentOf = (p: (typeof headings)[number]) =>
      p.getElementsByTagNameNS(WORD, 'ind')[0].getAttributeNS(WORD, 'left');
    expect(headings.map(indentOf)).toEqual(
      [630, expected, ...indents.slice(1)].map(String),
    );
    expect(xml).toContain(heading('Project A', expected));
    expect(xml).toContain('<w:pgMar w:top="90" w:bottom="270"/>');
  },
);
