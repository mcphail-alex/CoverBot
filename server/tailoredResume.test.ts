import AdmZip from 'adm-zip';
import { PDFDocument } from 'pdf-lib';
import { readResumeTemplate } from './resumeTemplate';
import {
  fitResume,
  rankBullets,
  resolveBulletText,
  selectResumeBullets,
  ResumeDoesNotFit,
} from './tailoredResume';

const mockCreateResponse = jest.fn();
jest.mock('./openaiClient', () => ({
  DEFAULT_OPENAI_MODEL: 'mock-model',
  getOpenAIClient: () => ({ responses: { create: mockCreateResponse } }),
}));

const groups = [
  {
    id: 'm',
    heading: 'M | Engineer',
    optional: false,
    bullets: ['M original 1', 'M original 2', 'M original 3'],
  },
  {
    id: 'r',
    heading: 'R | Engineer',
    optional: false,
    bullets: ['R original 1', 'R original 2'],
  },
  {
    id: 'p',
    heading: 'Open Source',
    optional: true,
    bullets: ['Project original'],
  },
];
const bullets = groups.flatMap(({ id, bullets: texts }) =>
  texts.map((text, i) => ({ id: `${id}${i}`, text, groupId: id })),
);

async function pages(n: number) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < n; i++) pdf.addPage();
  return Buffer.from(await pdf.save());
}

describe('ranking every original bullet', () => {
  beforeEach(() => {
    mockCreateResponse.mockReset();
  });

  it('requires scores for all original bullets, including optional projects', async () => {
    const bank = { id: 'bank', text: 'Bank accomplishment' };
    const scores = Object.fromEntries(bullets.map(({ id }) => [id, 0]));
    mockCreateResponse.mockResolvedValue({
      status: 'completed',
      output_text: JSON.stringify({
        originalScores: { ...scores, p0: 4 },
        bankRatings: [
          { groupId: 'm', bulletId: 'bank', relevance: 9 },
          { groupId: 'p', bulletId: 'p0', relevance: 10 },
        ],
      }),
    });

    const ratings = await rankBullets('job posting', groups, [
      ...bullets,
      bank,
    ]);
    const request = mockCreateResponse.mock.calls[0][0];
    expect(
      request.text.format.schema.properties.originalScores.required,
    ).toEqual(bullets.map(({ id }) => id));
    expect(ratings).toContainEqual({
      groupId: 'p',
      bulletId: 'p0',
      relevance: 4,
    });
    expect(ratings).not.toContainEqual({
      groupId: 'p',
      bulletId: 'p0',
      relevance: 10,
    });
    expect(ratings).toContainEqual({
      groupId: 'm',
      bulletId: 'bank',
      relevance: 9,
    });
  });

  it('does not silently treat an omitted original project as irrelevant', async () => {
    mockCreateResponse.mockResolvedValue({
      status: 'completed',
      output_text: JSON.stringify({
        originalScores: Object.fromEntries(
          bullets.filter(({ id }) => id !== 'p0').map(({ id }) => [id, 6]),
        ),
        bankRatings: [],
      }),
    });

    await expect(rankBullets('job posting', groups, bullets)).rejects.toThrow(
      'OpenAI did not score every original resume bullet',
    );
  });
});

describe('resume selection and fit', () => {
  it('orders relevant bullets and ignores unknown IDs and wrong-role template bullets', () => {
    const plan = selectResumeBullets(
      groups,
      [
        ...bullets,
        { id: 'bank', text: 'Bank accomplishment' },
        { id: 'bank-copy', text: 'R original 1' },
      ],
      [
        { groupId: 'm', bulletId: 'invented', relevance: 10 },
        { groupId: 'm', bulletId: 'r0', relevance: 10 },
        { groupId: 'm', bulletId: 'bank-copy', relevance: 10 },
        { groupId: 'm', bulletId: 'm1', relevance: 8 },
        { groupId: 'm', bulletId: 'bank', relevance: 9 },
        { groupId: 'r', bulletId: 'bank', relevance: 3 },
      ],
    );

    expect(plan.get('m')?.map(({ id }) => id)).toEqual([
      'bank',
      'm1',
      'm0',
      'm2',
    ]);
    expect(plan.get('r')?.map(({ id }) => id)).toEqual(['r0', 'r1']);
  });

  it('resolves model-selected IDs to the original wording, ignoring replacement text', async () => {
    const text = 'Shipped “Search & Filter” with 24% fewer queries.';
    const sources = [...bullets, { id: 'bank', text }];
    const plan = selectResumeBullets(groups, sources, [
      null,
      {
        groupId: 'm',
        bulletId: 'made-up',
        relevance: 10,
        text: 'New accomplishment',
      },
      {
        groupId: 'm',
        bulletId: 'bank',
        relevance: 9,
        text: 'Cut database costs in half.',
      },
    ]);
    const sourceText = new Map(sources.map(({ id, text }) => [id, text]));
    const render = jest.fn(
      async (ids: ReadonlyMap<string, readonly string[]>) => {
        expect(ids.get('m')?.[0]).toBe('bank');
        expect(resolveBulletText(ids, sourceText).get('m')).toEqual([
          text,
          'M original 1',
        ]);
        return pages(1);
      },
    );

    await fitResume(plan, groups, render);
    expect(render).toHaveBeenCalledTimes(1);
    expect(() =>
      resolveBulletText(new Map([['m', ['made-up']]]), sourceText),
    ).toThrow('unknown bullet ID');
  });

  it.each([
    { extraWeight: 5.2, expectedWork: 2, expectedProjects: 1 },
    { extraWeight: 8, expectedWork: 3, expectedProjects: 0 },
  ])(
    'prefers breadth only when relevance is close ($extraWeight)',
    async ({ extraWeight, expectedWork, expectedProjects }) => {
      const plan = selectResumeBullets(groups, bullets, [
        { groupId: 'm', bulletId: 'm0', relevance: 10 },
        { groupId: 'm', bulletId: 'm1', relevance: 9 },
        { groupId: 'm', bulletId: 'm2', relevance: extraWeight },
        { groupId: 'p', bulletId: 'p0', relevance: 5 },
      ]);
      const render = jest.fn(
        async (selection: ReadonlyMap<string, readonly string[]>) =>
          pages([...selection.values()].flat().length > 5 ? 2 : 1),
      );
      const pdf = await fitResume(plan, groups, render);

      expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
      const selected = render.mock.calls[1][0];
      expect(selected.get('m')).toHaveLength(expectedWork);
      expect(selected.get('p')).toHaveLength(expectedProjects);
      expect(selected.get('r')).toHaveLength(2);
    },
  );

  it('never downloads two pages or removes a mandatory job bullet', async () => {
    const plan = selectResumeBullets(groups, bullets, [
      ...bullets.map(({ id, groupId }) => ({
        groupId,
        bulletId: id,
        relevance: 5,
      })),
    ]);
    const twoPages = await pages(2);
    const render = jest.fn(
      async (_selected: ReadonlyMap<string, readonly string[]>) => twoPages,
    );

    await expect(fitResume(plan, groups, render)).rejects.toBeInstanceOf(
      ResumeDoesNotFit,
    );
    for (const [selection] of render.mock.calls) {
      expect(selection.get('m')!.length).toBeGreaterThanOrEqual(2);
      expect(selection.get('r')!.length).toBeGreaterThanOrEqual(2);
    }
    expect(render).toHaveBeenCalledTimes(3);
  });

  it('keeps a job with one distinct bullet without lowering other jobs’ minimum', async () => {
    const shortJob = { ...groups[0], bullets: ['M original 1'] };
    const longJob = {
      ...groups[1],
      bullets: ['R original 1', 'R original 2', 'R original 3'],
    };
    const jobs = [shortJob, longJob];
    const plan = selectResumeBullets(
      jobs,
      [
        bullets[0],
        ...bullets.filter(({ groupId }) => groupId === 'r'),
        { id: 'r2', text: 'R original 3', groupId: 'r' },
        { id: 'bank', text: 'M original 1' },
      ],
      [
        { groupId: 'm', bulletId: 'bank', relevance: 9 },
        ...['r0', 'r1', 'r2'].map((bulletId) => ({
          groupId: 'r',
          bulletId,
          relevance: 6,
        })),
      ],
    );
    const render = jest
      .fn(async (_selected: ReadonlyMap<string, readonly string[]>) => pages(1))
      .mockResolvedValueOnce(await pages(2));

    const pdf = await fitResume(plan, jobs, render);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
    expect(render.mock.calls.map(([selection]) => selection.get('m'))).toEqual([
      ['m0'],
      ['m0'],
    ]);
    expect(render.mock.calls[1][0].get('r')).toEqual(['r0', 'r1']);
  });

  it('reports the job if no existing bullet was selected instead of omitting it', async () => {
    const plan = selectResumeBullets([groups[0]], [], []);
    const render = jest.fn();

    await expect(fitResume(plan, [groups[0]], render)).rejects.toThrow(
      'Add an existing bullet for M | Engineer.',
    );
    expect(render).not.toHaveBeenCalled();
  });

  it('tries another relevant bullet after overflow, including bullets beyond the original slots', async () => {
    const jobs = [groups[1]];
    const plan = selectResumeBullets(
      jobs,
      [
        ...bullets.filter(({ groupId }) => groupId === 'r'),
        { id: 'long', text: 'A longer relevant source bullet' },
        { id: 'short', text: 'A shorter relevant source bullet' },
        { id: 'later', text: 'Another eligible bullet that does not fit' },
        { id: 'filler', text: 'Unrelated filler' },
      ],
      [
        { groupId: 'r', bulletId: 'r0', relevance: 10 },
        { groupId: 'r', bulletId: 'r1', relevance: 9 },
        { groupId: 'r', bulletId: 'long', relevance: 8 },
        { groupId: 'r', bulletId: 'short', relevance: 7 },
        { groupId: 'r', bulletId: 'later', relevance: 6 },
        { groupId: 'r', bulletId: 'filler', relevance: 1 },
      ],
    );
    const firstFit = await pages(1);
    const fuller = await pages(1);
    const twoPages = await pages(2);
    const render = jest.fn(
      async (ids: ReadonlyMap<string, readonly string[]>) => {
        const selected = ids.get('r') ?? [];
        if (selected.includes('long') || selected.includes('later'))
          return twoPages;
        return selected.includes('short') ? fuller : firstFit;
      },
    );
    expect(await fitResume(plan, jobs, render)).toBe(fuller);
    expect(render.mock.calls.map(([ids]) => ids.get('r'))).toEqual([
      ['r0', 'r1'],
      ['r0', 'r1', 'long'],
      ['r0', 'r1', 'short'],
      ['r0', 'r1', 'short', 'later'],
    ]);
  });

  it('bounds enrichment conversions and returns the last verified PDF', async () => {
    const jobs = [groups[1]];
    const extra = Array.from({ length: 10 }, (_, i) => ({
      id: `extra${i}`,
      text: `Related accomplishment ${i}`,
    }));
    const plan = selectResumeBullets(
      jobs,
      [...bullets.filter(({ groupId }) => groupId === 'r'), ...extra],
      ['r0', 'r1', ...extra.map(({ id }) => id)].map((bulletId, i) => ({
        groupId: 'r',
        bulletId,
        relevance: 10 - i * 0.1,
      })),
    );
    const onePage = await pages(1);
    const twoPages = await pages(2);
    const render = jest.fn(
      async (ids: ReadonlyMap<string, readonly string[]>) =>
        (ids.get('r')?.length ?? 0) > 2 ? twoPages : onePage,
    );
    expect(await fitResume(plan, jobs, render)).toBe(onePage);
    expect(render).toHaveBeenCalledTimes(7);
  });

  it('fills remaining space with useful supporting evidence but never superficial matches', async () => {
    const sources = [...bullets, { id: 'noise', text: 'Superficial overlap' }];
    const plan = selectResumeBullets(groups, sources, [
      { groupId: 'm', bulletId: 'm0', relevance: 9 },
      { groupId: 'm', bulletId: 'm1', relevance: 8 },
      { groupId: 'm', bulletId: 'm2', relevance: 4 },
      { groupId: 'r', bulletId: 'noise', relevance: 2 },
      { groupId: 'p', bulletId: 'p0', relevance: 4 },
    ]);
    const render = jest.fn(
      async (_ids: ReadonlyMap<string, readonly string[]>) => pages(1),
    );

    await fitResume(plan, groups, render);
    expect(render.mock.calls.map(([ids]) => [...ids.values()].flat())).toEqual([
      ['m0', 'm1', 'r0', 'r1'],
      ['m0', 'm1', 'r0', 'r1', 'p0'],
      ['m0', 'm1', 'm2', 'r0', 'r1', 'p0'],
    ]);
  });
});

it('reuses a job’s existing formatting for multiple added bullet paragraphs', async () => {
  const zip = new AdmZip();
  const styles =
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>';
  const bulletProperties =
    '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>';
  const sizedRun = '<w:r><w:rPr><w:sz w:val="20"/></w:rPr>';
  const paragraph = (text: string, bullet = false) =>
    `<w:p>${bullet ? bulletProperties : ''}${sizedRun}<w:t>${text}</w:t></w:r></w:p>`;
  zip.addFile('word/styles.xml', Buffer.from(styles));
  zip.addFile(
    'word/document.xml',
    Buffer.from(`
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      ${paragraph('Experience')}${paragraph('Engineer | Acme')}
      ${paragraph('Original first</w:t><w:br/><w:t>continued', true)}
      ${paragraph('Open Source Projects')}${paragraph('Library')}${paragraph('Built a library', true)}
      ${paragraph('Education')}${paragraph('College')}
      <w:sectPr><w:pgMar w:top="720"/></w:sectPr>
    </w:body></w:document>
  `),
  );
  const template = readResumeTemplate(zip.toBuffer());
  expect(template.groups).toHaveLength(2);
  expect(template.groups[1].optional).toBe(true);
  expect(template.groups[0].bullets[0]).toBe('Original first\ncontinued');

  const replacement =
    'Built & shipped\nSearch & Filter\twith 24% fewer queries.';
  const candidates = [
    { id: 'original', groupId: 'group-1', text: template.groups[0].bullets[0] },
    { id: 'bank', text: replacement },
    { id: 'short', text: 'A third relevant accomplishment.' },
  ];
  const plan = selectResumeBullets(template.groups, candidates, [
    { groupId: 'group-1', bulletId: 'bank', relevance: 5 },
    { groupId: 'group-1', bulletId: 'original', relevance: 9 },
    { groupId: 'group-1', bulletId: 'short', relevance: 5 },
  ]);
  const render = jest.fn(
    async (ids: ReadonlyMap<string, readonly string[]>) => {
      const rendered = template.render(
        resolveBulletText(
          ids,
          new Map(candidates.map(({ id, text }) => [id, text])),
        ),
      );
      const expected = ['Original first\ncontinued', replacement];
      if (ids.get('group-1')?.includes('short'))
        expected.push(candidates[2].text);
      expect(readResumeTemplate(rendered).groups[0].bullets).toEqual(expected);
      const output = new AdmZip(rendered);
      const xml = output.readAsText('word/document.xml');
      expect(output.readAsText('word/styles.xml')).toBe(styles);
      expect(xml).toContain('<w:pgMar w:top="720"/>');
      expect(xml.split(bulletProperties + sizedRun)).toHaveLength(
        expected.length + 1,
      );
      expect(xml).toContain('Built &amp; shipped');
      expect(xml).toContain('College');
      expect(xml).not.toContain('Open Source Projects');
      expect(xml).not.toContain('Built a library');
      return pages(1);
    },
  );
  await fitResume(plan, template.groups, render);
  expect(render).toHaveBeenCalledTimes(2);
  expect(render.mock.calls[1][0].get('group-1')).toEqual([
    'original',
    'bank',
    'short',
  ]);
});

it('keeps individual projects intact and restores a shorter relevant project after trimming', async () => {
  const zip = new AdmZip();
  zip.addFile(
    'word/document.xml',
    Buffer.from(`
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Experience</w:t></w:r></w:p>
      <w:p><w:r><w:t>Engineer | Acme</w:t></w:r></w:p>
      <w:p><w:r><w:t>• Built one</w:t></w:r></w:p>
      <w:p><w:r><w:t>• Built two</w:t></w:r></w:p>
      <w:p><w:r><w:t>Open Source Projects</w:t></w:r></w:p>
      <w:p><w:r><w:t>Long Project</w:t></w:r></w:p>
      <w:p><w:pPr><w:ind w:left="270" w:hanging="270"/></w:pPr><w:r><w:t>• Added an</w:t></w:r></w:p>
      <w:p><w:pPr><w:ind w:left="270"/></w:pPr><w:r><w:t>important continuation.</w:t></w:r></w:p>
      <w:p><w:r><w:t>Short Project</w:t></w:r></w:p>
      <w:p><w:r><w:t>• Wrote a library.</w:t></w:r></w:p>
      <w:p><w:r><w:t>Education</w:t></w:r></w:p>
    </w:body></w:document>
  `),
  );
  const template = readResumeTemplate(zip.toBuffer());
  expect(template.groups[1].bullets).toEqual([
    'Added an\nimportant continuation.',
  ]);
  const candidates = template.groups.flatMap(({ id, bullets: texts }) =>
    texts.map((text, i) => ({ id: `${id}-${i}`, groupId: id, text })),
  );
  const source = [...candidates, { id: 'fragment', text: 'Added an' }];
  const plan = selectResumeBullets(template.groups, source, [
    { groupId: 'group-2', bulletId: 'fragment', relevance: 8 },
    { groupId: 'group-3', bulletId: 'group-3-0', relevance: 7 },
  ]);
  expect(plan.get('group-2')?.map(({ id }) => id)).toEqual(['group-2-0']);
  const render = jest.fn(
    async (ids: ReadonlyMap<string, readonly string[]>) => {
      const selection = resolveBulletText(
        ids,
        new Map(source.map(({ id, text }) => [id, text])),
      );
      const xml = new AdmZip(template.render(selection)).readAsText(
        'word/document.xml',
      );
      const hasLong = Boolean(ids.get('group-2')?.length);
      const hasShort = Boolean(ids.get('group-3')?.length);
      expect(xml.includes('Long Project')).toBe(hasLong);
      expect(xml.includes('important continuation.')).toBe(hasLong);
      expect(xml.includes('Short Project')).toBe(hasShort);
      expect(xml.includes('Open Source Projects')).toBe(hasLong || hasShort);
      return pages(hasLong ? 2 : 1);
    },
  );

  const result = await fitResume(plan, template.groups, render);
  expect((await PDFDocument.load(result)).getPageCount()).toBe(1);
  expect(render.mock.calls.map(([ids]) => [...ids.values()].flat())).toEqual([
    ['group-1-0', 'group-1-1', 'group-2-0', 'group-3-0'],
    ['group-1-0', 'group-1-1', 'group-2-0'],
    ['group-1-0', 'group-1-1'],
    ['group-1-0', 'group-1-1', 'group-3-0'],
  ]);
});
