import app from './app';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { getLocalCalendarDate } from '../shared/resumeFilename';
import * as resume from './tailoredResume';

jest.mock('./controllers/naturalLanguageController', () => ({
  parseNaturalLanguageQuery: jest.fn((req, res, next) => {
    res.locals.naturalLanguageQuery = req.body.naturalLanguageQuery;
    next();
  }),
}));

jest.mock('./controllers/openaiController', () => ({
  queryOpenAI: jest.fn((_req, res, next) => {
    res.locals.coverLetter =
      'Dear Acme Corp Hiring Team,\n\nExcited to apply.\n';
    next();
  }),
}));

describe('POST /api', () => {
  it('should return 200 and the generated cover letter', async () => {
    const response = await request(app)
      .post('/api')
      .send({
        naturalLanguageQuery: 'Senior engineer role at Acme Corp',
      })
      .set('Content-Type', 'application/json');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      coverLetter: 'Dear Acme Corp Hiring Team,\n\nExcited to apply.\n',
      pdfFilename: 'Cover Letter - Acme Corp.pdf',
    });
  });
});

describe('POST /api/pdf', () => {
  it('should return 400 when cover letter text is missing', async () => {
    const response = await request(app)
      .post('/api/pdf')
      .send({ naturalLanguageQuery: 'Role at Acme' })
      .set('Content-Type', 'application/json');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      err: 'Cover letter text is required to build a PDF',
    });
  });

  it('should return a PDF for cover letter text', async () => {
    const response = await request(app)
      .post('/api/pdf')
      .send({
        coverLetter: 'Dear Acme Corp Hiring Team,\n\nEdited body text.\n',
        naturalLanguageQuery: 'Senior engineer role at Acme Corp',
      })
      .set('Content-Type', 'application/json');

    expect(response.status).toBe(200);
    expect(response.body.pdfFilename).toBe('Cover Letter - Acme Corp.pdf');
    expect(typeof response.body.pdfBase64).toBe('string');
    expect(response.body.pdfBase64.length).toBeGreaterThan(100);
  });
});

describe('POST /api/resume', () => {
  afterEach(() => jest.restoreAllMocks());

  it('rejects a missing job description', async () => {
    await request(app).post('/api/resume').send({ naturalLanguageQuery: ' ' }).expect(400);
  });

  it('downloads the generated PDF using the pasted job description', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const generate = jest.spyOn(resume, 'generateTailoredResume')
      .mockResolvedValue(Buffer.from(await pdf.save()));

    const response = await request(app)
      .post('/api/resume')
      .send({ naturalLanguageQuery: 'Engineer at Acme', localDate: '2026-12-15' })
      .expect('Content-Type', /application\/pdf/)
      .expect('Content-Disposition', 'attachment; filename="Alex McPhail - 2026-12-15 - Acme.pdf"')
      .expect(200);

    expect(generate).toHaveBeenCalledWith('Engineer at Acme');
    expect((await PDFDocument.load(response.body)).getPageCount()).toBe(1);
  });

  it('uses cover-letter company context when the job description does not identify a company', async () => {
    jest.spyOn(resume, 'generateTailoredResume').mockResolvedValue(Buffer.from('%PDF'));

    await request(app)
      .post('/api/resume')
      .send({
        naturalLanguageQuery: 'Apply at www.acme.com',
        coverLetter: 'Dear Acme Hiring Team,\n\nBody',
        localDate: '2026-12-15',
      })
      .expect('Content-Disposition', 'attachment; filename="Alex McPhail - 2026-12-15 - Acme.pdf"')
      .expect(200);
  });

  it.each([undefined, '2026-02-31'])(
    'omits an unknown company and uses the server calendar date when no valid date is supplied (%s)',
    async (localDate) => {
      jest.spyOn(resume, 'generateTailoredResume').mockResolvedValue(Buffer.from('%PDF'));

      await request(app)
        .post('/api/resume')
        .send({
          naturalLanguageQuery: 'Apply at www.example.com',
          coverLetter: 'Dear Hiring Manager,\n\nBody',
          localDate,
        })
        .expect('Content-Disposition', `attachment; filename="Alex McPhail - ${getLocalCalendarDate()}.pdf"`)
        .expect(200);
    },
  );

  it('explains why a resume cannot be downloaded instead of returning a partial PDF', async () => {
    jest.spyOn(resume, 'generateTailoredResume')
      .mockRejectedValue(new resume.ResumeDoesNotFit('The minimum resume exceeds one page.'));

    await request(app)
      .post('/api/resume')
      .send({ naturalLanguageQuery: 'Engineer at Acme' })
      .expect(422, { err: 'The minimum resume exceeds one page.' });
  });
});
