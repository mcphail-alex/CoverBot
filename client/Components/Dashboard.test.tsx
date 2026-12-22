/**
 * @jest-environment jsdom
 */

import React from 'react';
import { act, cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import Dashboard from './Dashboard';
import { getLocalCalendarDate } from '../../shared/resumeFilename';
import 'whatwg-fetch';
import nock from 'nock';

const sampleCoverLetter =
  'Dear Hiring Manager,\n\nI am excited to apply for this role.\n';

describe('Dashboard Component', () => {
  beforeAll(() => {
    nock(window.location.origin)
      .persist()
      .post('/api', {
        naturalLanguageQuery: 'Senior engineer role at Acme',
      })
      .reply(200, {
        coverLetter: sampleCoverLetter,
        pdfFilename: 'Cover Letter - Acme.pdf',
      });

    nock(window.location.origin)
      .persist()
      .post('/api', {
        naturalLanguageQuery: 'This API call fails',
      })
      .reply(500, {
        err: 'An error occurred',
      });

    nock(window.location.origin)
      .persist()
      .post('/api/pdf', (body) => typeof body.coverLetter === 'string')
      .reply(200, {
        pdfBase64: 'cGRm',
        pdfFilename: 'Cover Letter - Acme.pdf',
      });

    nock(window.location.origin)
      .persist()
      .post(
        '/api/follow-up',
        (body) =>
          body.question === 'Why do you want to work here?' &&
          body.jobDescription === 'Senior engineer role at Acme' &&
          typeof body.coverLetter === 'string',
      )
      .reply(200, {
        answer: 'I want to help Acme build products customers value.',
      });
  });

  afterAll(() => {
    nock.cleanAll();
  });

  test('renders the form elements correctly', () => {
    render(<Dashboard />);
    expect(
      screen.getByPlaceholderText('Enter the job description here...'),
    ).toBeInTheDocument();
    expect(screen.getByText('Generate Cover Letter')).toBeInTheDocument();
    expect(screen.getByText('Cover Letter')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate Resume PDF' })).toBeDisabled();
  });

  test('requests a tailored resume without requiring a cover letter', async () => {
    const request = nock(window.location.origin)
      .post('/api/resume', {
        naturalLanguageQuery: 'Senior engineer role at Acme',
        localDate: getLocalCalendarDate(),
      })
      .reply(422, { err: 'Add the old resume template.' });

    render(<Dashboard />);
    fireEvent.change(screen.getByPlaceholderText('Enter the job description here...'), {
      target: { value: 'Senior engineer role at Acme' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate Resume PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Add the old resume template.');
    expect(screen.getByRole('button', { name: 'Generate Resume PDF' })).toBeEnabled();
    expect(request.isDone()).toBe(true);
  });

  describe('resume preview and download', () => {
    let createObjectURL: jest.Mock;
    let revokeObjectURL: jest.Mock;
    let click: jest.SpyInstance;
    let fetchRequest: jest.SpyInstance<ReturnType<typeof fetch>, Parameters<typeof fetch>>;
    const pdfHeaders = { 'Content-Type': 'application/pdf' };

    beforeEach(() => {
      let nextUrl = 1;
      createObjectURL = jest.fn(() => `blob:resume-${nextUrl++}`);
      revokeObjectURL = jest.fn();
      Object.defineProperties(URL, {
        createObjectURL: { configurable: true, value: createObjectURL },
        revokeObjectURL: { configurable: true, value: revokeObjectURL },
      });
      click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      fetchRequest = jest.spyOn(window, 'fetch');
    });

    afterEach(() => {
      cleanup();
      click.mockRestore();
      fetchRequest.mockRestore();
      Reflect.deleteProperty(URL, 'createObjectURL');
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    });

    function setJobDescription(value: string) {
      fireEvent.change(screen.getByPlaceholderText('Enter the job description here...'), {
        target: { value },
      });
    }

    function generateResume() {
      fireEvent.click(screen.getByRole('button', { name: 'Generate Resume PDF' }));
    }

    function pdfResponse(bytes: string) {
      return new Response(new Blob([bytes], { type: 'application/pdf' }), { headers: pdfHeaders });
    }

    test('previews the PDF without a letter or automatic download, then serves those same bytes by name', async () => {
      const localDate = getLocalCalendarDate();
      const naturalLanguageQuery = 'Company: 星光\nHiring a senior engineer.';
      const filename = `Alex McPhail - ${localDate} - 星光.pdf`;
      const request = nock(window.location.origin)
        .post('/api/resume', { naturalLanguageQuery, localDate })
        .reply(200, '%PDF', {
          ...pdfHeaders,
          'Content-Disposition': `attachment; filename="Alex McPhail - ${localDate} - ??.pdf"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        });

      const { unmount } = render(<Dashboard />);
      setJobDescription(naturalLanguageQuery);
      generateResume();
      expect(screen.getByRole('status')).toHaveTextContent('Building the one-page resume');
      expect(screen.getByRole('button', { name: 'Building Resume...' })).toBeDisabled();
      expect(screen.queryByRole('link', { name: 'Download PDF' })).not.toBeInTheDocument();

      const preview = await screen.findByLabelText('Resume PDF preview');
      expect(preview).toHaveAttribute('type', 'application/pdf');
      expect(preview).toHaveAttribute('data', 'blob:resume-1');
      expect(createObjectURL).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'application/pdf', size: 4 }),
      );
      expect(click).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('Resume ready');
      expect(screen.getByRole('link', { name: 'Open PDF in a new tab' }))
        .toHaveAttribute('href', 'blob:resume-1');

      const download = screen.getByRole('link', { name: 'Download PDF' });
      expect(download).toHaveAttribute('href', 'blob:resume-1');
      expect(download).toHaveAttribute('download', filename);
      download.addEventListener('click', (event) => event.preventDefault(), { once: true });
      fireEvent.click(download);
      expect(fetchRequest).toHaveBeenCalledTimes(1);
      expect(request.isDone()).toBe(true);

      unmount();
      expect(revokeObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:resume-1');
    });

    test('sends an already generated letter only for the job it was generated for', async () => {
      const localDate = getLocalCalendarDate();
      const firstJob = 'Build scalable web apps';
      const nextJob = 'Apply at www.example.com for the engineering opening';
      const coverLetter = 'Dear Acme Hiring Team,\n\nBody';
      const firstFilename = `Alex McPhail - ${localDate} - Acme.pdf`;
      const nextFilename = `Alex McPhail - ${localDate}.pdf`;
      const requests = nock(window.location.origin)
        .post('/api', { naturalLanguageQuery: firstJob })
        .reply(200, { coverLetter })
        .post('/api/resume', { naturalLanguageQuery: firstJob, coverLetter, localDate })
        .reply(200, '%PDF', {
          ...pdfHeaders,
          'Content-Disposition': `attachment; filename="${firstFilename}"`,
        })
        .post('/api/resume', { naturalLanguageQuery: nextJob, localDate })
        .reply(200, '%PDF', pdfHeaders);

      render(<Dashboard />);
      setJobDescription(firstJob);
      fireEvent.click(screen.getByRole('button', { name: 'Generate Cover Letter' }));
      expect(await screen.findByLabelText('Editable cover letter')).toHaveValue(coverLetter);
      generateResume();
      expect(await screen.findByRole('link', { name: 'Download PDF' }))
        .toHaveAttribute('download', firstFilename);
      expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled();

      setJobDescription(nextJob);
      expect(screen.queryByRole('link', { name: 'Download PDF' })).not.toBeInTheDocument();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:resume-1');
      expect(screen.getByLabelText('Editable cover letter')).toHaveValue(coverLetter);
      expect(screen.getByLabelText('Application question')).toBeInTheDocument();
      generateResume();
      expect(await screen.findByRole('link', { name: 'Download PDF' }))
        .toHaveAttribute('download', nextFilename);
      expect(requests.isDone()).toBe(true);
    });

    test('clears the old preview immediately when regenerating, including on failure', async () => {
      const naturalLanguageQuery = 'Engineer at Acme';
      const body = { naturalLanguageQuery, localDate: getLocalCalendarDate() };
      const requests = nock(window.location.origin)
        .post('/api/resume', body)
        .reply(200, '%PDF', pdfHeaders)
        .post('/api/resume', body)
        .reply(422, { err: 'The required content no longer fits.' });

      render(<Dashboard />);
      setJobDescription(naturalLanguageQuery);
      generateResume();
      await screen.findByRole('link', { name: 'Download PDF' });

      generateResume();
      expect(screen.queryByLabelText('Resume PDF preview')).not.toBeInTheDocument();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:resume-1');
      expect(await screen.findByRole('alert')).toHaveTextContent('The required content no longer fits.');
      expect(screen.queryByRole('link', { name: 'Download PDF' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Generate Resume PDF' })).toBeEnabled();
      expect(requests.isDone()).toBe(true);
    });

    test.each([
      ['PDF', () => pdfResponse('%PDF-old')],
      ['error', () => new Response('{"err":"Old request failed."}', { status: 422 })],
    ])('discards a stale %s response even if it arrives after the new resume', async (_label, response) => {
      let finishOld!: (response: Response) => void;
      const oldResponse = new Promise<Response>((resolve) => { finishOld = resolve; });
      fetchRequest
        .mockReturnValueOnce(oldResponse)
        .mockResolvedValueOnce(pdfResponse('%PDF-current'));

      render(<Dashboard />);
      setJobDescription('Engineer at Old Company');
      generateResume();
      const oldSignal = fetchRequest.mock.calls[0][1]?.signal;
      expect(oldSignal?.aborted).toBe(false);

      setJobDescription('Engineer at New Company');
      expect(oldSignal?.aborted).toBe(true);
      generateResume();
      const download = await screen.findByRole('link', { name: 'Download PDF' });
      expect(download).toHaveAttribute('href', 'blob:resume-1');

      await act(async () => finishOld(response()));
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('link', { name: 'Download PDF' })).toBe(download);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('aborts generation on unmount without creating a Blob URL from a late response', async () => {
      let finishRequest!: (response: Response) => void;
      fetchRequest.mockReturnValueOnce(
        new Promise<Response>((resolve) => { finishRequest = resolve; }),
      );
      const { unmount } = render(<Dashboard />);
      setJobDescription('Engineer at Acme');
      generateResume();
      const signal = fetchRequest.mock.calls[0][1]?.signal;
      unmount();

      expect(signal?.aborted).toBe(true);
      await act(async () => finishRequest(pdfResponse('%PDF-late')));
      expect(createObjectURL).not.toHaveBeenCalled();
    });

    test('does not make a non-PDF response available for download', async () => {
      fetchRequest.mockResolvedValueOnce(new Response('Unexpected HTML'));
      render(<Dashboard />);
      setJobDescription('Engineer at Acme');
      generateResume();

      expect(await screen.findByRole('alert')).toHaveTextContent('The server did not return a resume PDF.');
      expect(screen.queryByRole('link', { name: 'Download PDF' })).not.toBeInTheDocument();
      expect(createObjectURL).not.toHaveBeenCalled();
    });
  });

  test('displays loading state when form is submitted', async () => {
    render(<Dashboard />);
    fireEvent.change(
      screen.getByPlaceholderText('Enter the job description here...'),
      {
        target: { value: 'Senior engineer role at Acme' },
      },
    );
    fireEvent.click(screen.getByText('Generate Cover Letter'));

    expect(screen.getByText('Generating...')).toBeInTheDocument();
  });

  test('displays error message on failed API call', async () => {
    render(<Dashboard />);
    fireEvent.change(
      screen.getByPlaceholderText('Enter the job description here...'),
      {
        target: { value: 'This API call fails' },
      },
    );
    fireEvent.click(screen.getByText('Generate Cover Letter'));

    await waitFor(() =>
      expect(screen.getByText('An error occurred')).toBeInTheDocument(),
    );
  });

  test('shows editable cover letter on successful API call', async () => {
    render(<Dashboard />);
    fireEvent.change(
      screen.getByPlaceholderText('Enter the job description here...'),
      {
        target: { value: 'Senior engineer role at Acme' },
      },
    );
    fireEvent.click(screen.getByText('Generate Cover Letter'));

    await waitFor(() =>
      expect(
        screen.getByLabelText('Editable cover letter'),
      ).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Editable cover letter')).toHaveValue(
      sampleCoverLetter,
    );
    expect(screen.getByLabelText('Application question')).toBeInTheDocument();
  });

  test('hides application question until a cover letter is generated', () => {
    render(<Dashboard />);
    expect(
      screen.queryByLabelText('Application question'),
    ).not.toBeInTheDocument();
  });

  test('answers a follow-up application question using generated context', async () => {
    render(<Dashboard />);
    fireEvent.change(
      screen.getByPlaceholderText('Enter the job description here...'),
      {
        target: { value: 'Senior engineer role at Acme' },
      },
    );
    fireEvent.click(screen.getByText('Generate Cover Letter'));

    const question = await screen.findByLabelText('Application question');
    fireEvent.change(question, {
      target: { value: 'Why do you want to work here?' },
    });
    fireEvent.click(screen.getByText('Generate Answer'));

    expect(
      await screen.findByLabelText('Editable application answer'),
    ).toHaveValue('I want to help Acme build products customers value.');
  });

  test('requests PDF with edited cover letter text on download', async () => {
    render(<Dashboard />);
    fireEvent.change(
      screen.getByPlaceholderText('Enter the job description here...'),
      {
        target: { value: 'Senior engineer role at Acme' },
      },
    );
    fireEvent.click(screen.getByText('Generate Cover Letter'));

    const editor = await screen.findByLabelText('Editable cover letter');
    fireEvent.change(editor, {
      target: { value: 'Dear Acme,\n\nEdited paragraph.\n' },
    });
    fireEvent.click(screen.getByText('Download PDF'));

    await waitFor(() =>
      expect(screen.queryByText('Building PDF...')).not.toBeInTheDocument(),
    );
  });

  test('clears previous results and error messages on new submission', async () => {
    render(<Dashboard />);
    fireEvent.change(
      screen.getByPlaceholderText('Enter the job description here...'),
      {
        target: { value: 'This API call fails' },
      },
    );
    fireEvent.click(screen.getByText('Generate Cover Letter'));

    await waitFor(() =>
      expect(screen.getByText('An error occurred')).toBeInTheDocument(),
    );

    fireEvent.change(
      screen.getByPlaceholderText('Enter the job description here...'),
      {
        target: { value: 'Senior engineer role at Acme' },
      },
    );
    fireEvent.click(screen.getByText('Generate Cover Letter'));

    await waitFor(() =>
      expect(screen.queryByText('An error occurred')).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Editable cover letter')).toHaveValue(
        sampleCoverLetter,
      ),
    );
  });
});
