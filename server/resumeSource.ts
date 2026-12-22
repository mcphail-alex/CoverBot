import { GoogleAuth } from 'google-auth-library';
import { readResumeText } from './resumePath.js';

type DocsBody = { content?: DocsElement[] };
type DocsElement = {
  paragraph?: {
    bullet?: { nestingLevel?: number };
    elements?: { textRun?: { content?: string } }[];
  };
  table?: { tableRows?: { tableCells?: DocsBody[] }[] };
};
type DocsTab = {
  tabProperties?: { title?: string };
  documentTab?: { body?: DocsBody };
  childTabs?: DocsTab[];
};
type GoogleDoc = { body?: DocsBody; tabs?: DocsTab[] };
type ExperienceLine = { text: string; bullet?: { nestingLevel?: number } };

const auth = new GoogleAuth({
  scopes: ['https://www.googleapis.com/auth/documents.readonly'],
});
const driveAuth = new GoogleAuth({
  scopes: ['https://www.googleapis.com/auth/drive.readonly'],
});

function parseDocumentId(value: string, setting = 'RESUME_GOOGLE_DOC'): string {
  if (/^[A-Za-z0-9_-]+$/.test(value)) {
    return value;
  }

  const url = URL.parse(value);
  const documentId = url?.pathname.match(
    /^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/(?:edit|view|preview|copy))?\/?$/,
  )?.[1];
  if (url?.origin !== 'https://docs.google.com' || !documentId) {
    throw new Error(
      `${setting} must be a Google Docs edit/share URL or document ID`,
    );
  }
  return documentId;
}

function bodyLines(body?: DocsBody): ExperienceLine[] {
  return (body?.content ?? []).flatMap(({ paragraph, table }) => {
    if (paragraph) {
      const text = paragraph.elements
        ?.map(({ textRun }) => textRun?.content ?? '')
        .join('')
        .trim();
      if (!text) return [];
      return [{ text, bullet: paragraph.bullet }];
    }

    return (table?.tableRows ?? []).flatMap(({ tableCells }) =>
      (tableCells ?? []).flatMap(bodyLines),
    );
  });
}

function tabSections(tab: DocsTab): ExperienceLine[][] {
  const lines = bodyLines(tab.documentTab?.body);
  const title = tab.tabProperties?.title?.trim();
  const section = [
    ...(title && lines.length ? [{ text: title }] : []),
    ...lines,
  ];
  return [
    ...(section.length ? [section] : []),
    ...(tab.childTabs ?? []).flatMap(tabSections),
  ];
}

async function loadDocSections(
  configuredDoc: string,
): Promise<ExperienceLine[][]> {
  const documentId = parseDocumentId(configuredDoc);
  const { data } = await auth.request<GoogleDoc>({
    url: `https://docs.googleapis.com/v1/documents/${documentId}`,
    params: {
      includeTabsContent: true,
      suggestionsViewMode: 'PREVIEW_WITHOUT_SUGGESTIONS',
    },
    timeout: 10_000,
  });

  const sections = data.tabs?.length
    ? data.tabs.flatMap(tabSections)
    : [bodyLines(data.body)];
  if (!sections.some((section) => section.length)) {
    throw new Error(
      'The configured Google Doc has no readable experience text',
    );
  }
  return sections;
}

export async function loadResumeExperience(): Promise<string> {
  const configuredDoc = process.env.RESUME_GOOGLE_DOC?.trim();
  if (!configuredDoc) return readResumeText();
  const sections = await loadDocSections(configuredDoc);
  return sections
    .map((section) =>
      section
        .map(({ text, bullet }) =>
          bullet ? `${'  '.repeat(bullet.nestingLevel ?? 0)}- ${text}` : text,
        )
        .join('\n'),
    )
    .join('\n\n');
}

export async function loadResumeBankBullets(): Promise<
  { text: string; heading: string }[]
> {
  const configuredDoc = process.env.RESUME_GOOGLE_DOC?.trim();
  const sections = configuredDoc
    ? await loadDocSections(configuredDoc)
    : [
        readResumeText()
          .split(/\r?\n/)
          .map((text): ExperienceLine => ({ text: text.trim() })),
      ];

  return sections.flatMap((section) => {
    let heading = '';
    return section.flatMap(({ text, bullet }) => {
      if (!text) return [];
      if (bullet) return [{ text, heading }];
      const match = text.match(/^[•●▪◦‣*–-][^\S\r\n]+([\s\S]+)$/u);
      if (match) return [{ text: match[1], heading }];
      heading = text;
      return [];
    });
  });
}

export async function exportResumeTemplateDocx(
  configuredDoc: string,
): Promise<Buffer> {
  const documentId = parseDocumentId(
    configuredDoc,
    'RESUME_TEMPLATE_GOOGLE_DOC',
  );
  const { data } = await driveAuth.request<ArrayBuffer>({
    url: `https://www.googleapis.com/drive/v3/files/${documentId}/export`,
    params: {
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    responseType: 'arraybuffer',
    timeout: 10_000,
  });
  return Buffer.from(data);
}
