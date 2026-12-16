import { loadResumeExperience } from './resumeSource';
import { readResumeText } from './resumePath';

const mockRequest = jest.fn();

jest.mock('google-auth-library', () => ({
  GoogleAuth: jest.fn(() => ({
    request: (...args: unknown[]) => mockRequest(...args),
  })),
}));
jest.mock('./resumePath', () => ({ readResumeText: jest.fn() }));

const paragraph = (content: string) => ({
  paragraph: { elements: [{ textRun: { content } }] },
});

describe('loadResumeExperience', () => {
  const previousDoc = process.env.RESUME_GOOGLE_DOC;

  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.RESUME_GOOGLE_DOC;
  });

  afterEach(() => {
    if (previousDoc === undefined) delete process.env.RESUME_GOOGLE_DOC;
    else process.env.RESUME_GOOGLE_DOC = previousDoc;
  });

  it('uses the existing local resume when no Google Doc is configured', async () => {
    jest.mocked(readResumeText).mockReturnValue('- Built an internal tool');

    await expect(loadResumeExperience()).resolves.toBe('- Built an internal tool');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('loads the latest content and preserves headings and nested bullets', async () => {
    process.env.RESUME_GOOGLE_DOC = 'https://docs.google.com/document/d/abc-123/edit?tab=t.0';
    mockRequest
      .mockResolvedValueOnce({
        data: {
          tabs: [{
            tabProperties: { title: 'Engineering' },
            documentTab: { body: { content: [paragraph('Acme | Senior Engineer\n')] } },
            childTabs: [{
              tabProperties: { title: 'Projects' },
              documentTab: {
                body: {
                  content: [{
                    paragraph: {
                      bullet: { nestingLevel: 1 },
                      elements: [
                        { textRun: { content: 'Built ' } },
                        { textRun: { content: 'developer tools\n' } },
                      ],
                    },
                  }],
                },
              },
            }],
          }],
        },
      })
      .mockResolvedValueOnce({
        data: { body: { content: [paragraph('Shipped a new tool\n')] } },
      });

    await expect(loadResumeExperience()).resolves.toBe(
      'Engineering\nAcme | Senior Engineer\n\nProjects\n  - Built developer tools',
    );
    await expect(loadResumeExperience()).resolves.toBe('Shipped a new tool');
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(mockRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://docs.googleapis.com/v1/documents/abc-123',
        params: {
          includeTabsContent: true,
          suggestionsViewMode: 'PREVIEW_WITHOUT_SUGGESTIONS',
        },
      }),
    );
    expect(readResumeText).not.toHaveBeenCalled();
  });

  it('rejects a non-Google URL before making a request', async () => {
    process.env.RESUME_GOOGLE_DOC = 'https://example.com/document/d/abc-123/edit';

    await expect(loadResumeExperience()).rejects.toThrow('RESUME_GOOGLE_DOC');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('reports an empty document without falling back to the local resume', async () => {
    process.env.RESUME_GOOGLE_DOC = 'abc-123';
    mockRequest.mockResolvedValue({
      data: { tabs: [{ tabProperties: { title: 'Engineering' } }] },
    });

    await expect(loadResumeExperience()).rejects.toThrow('no readable experience text');
    expect(readResumeText).not.toHaveBeenCalled();
  });

  it('reports a Google API error without falling back to the local resume', async () => {
    process.env.RESUME_GOOGLE_DOC = 'abc-123';
    mockRequest.mockRejectedValue(new Error('Permission denied'));

    await expect(loadResumeExperience()).rejects.toThrow('Permission denied');
    expect(readResumeText).not.toHaveBeenCalled();
  });
});
