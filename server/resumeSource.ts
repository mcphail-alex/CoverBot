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

const auth = new GoogleAuth({
  scopes: ['https://www.googleapis.com/auth/documents.readonly'],
});

function parseDocumentId(value: string): string {
  if (/^[A-Za-z0-9_-]+$/.test(value)) {
    return value;
  }

  const url = URL.parse(value);
  const documentId = url?.pathname.match(
    /^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/(?:edit|view|preview|copy))?\/?$/,
  )?.[1];
  if (url?.origin !== 'https://docs.google.com' || !documentId) {
    throw new Error('RESUME_GOOGLE_DOC must be a Google Docs edit/share URL or document ID');
  }
  return documentId;
}

function bodyLines(body?: DocsBody): string[] {
  return (body?.content ?? []).flatMap(({ paragraph, table }) => {
    if (paragraph) {
      const text = paragraph.elements?.map(({ textRun }) => textRun?.content ?? '').join('').trim();
      if (!text) return [];
      const bullet = paragraph.bullet;
      return [bullet ? `${'  '.repeat(bullet.nestingLevel ?? 0)}- ${text}` : text];
    }

    return (table?.tableRows ?? []).flatMap(({ tableCells }) =>
      (tableCells ?? []).flatMap(bodyLines),
    );
  });
}

function tabSections(tab: DocsTab): string[] {
  const lines = bodyLines(tab.documentTab?.body);
  const title = tab.tabProperties?.title?.trim();
  const section = lines.length ? [...(title ? [title] : []), ...lines].join('\n') : '';
  return [...(section ? [section] : []), ...(tab.childTabs ?? []).flatMap(tabSections)];
}

export async function loadResumeExperience(): Promise<string> {
  const configuredDoc = process.env.RESUME_GOOGLE_DOC?.trim();
  if (!configuredDoc) {
    return readResumeText();
  }

  const documentId = parseDocumentId(configuredDoc);
  const { data } = await auth.request<GoogleDoc>({
    url: `https://docs.googleapis.com/v1/documents/${documentId}`,
    params: {
      includeTabsContent: true,
      suggestionsViewMode: 'PREVIEW_WITHOUT_SUGGESTIONS',
    },
    timeout: 10_000,
  });

  const experience = data.tabs?.length
    ? data.tabs.flatMap(tabSections).join('\n\n')
    : bodyLines(data.body).join('\n');
  if (!experience) {
    throw new Error('The configured Google Doc has no readable experience text');
  }
  return experience;
}
