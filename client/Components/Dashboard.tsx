import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildResumePdfFilename,
  getLocalCalendarDate,
} from '../../shared/resumeFilename';

interface GenerateCoverLetterResponse {
  coverLetter: string;
  pdfFilename?: string;
}

interface RenderPdfResponse {
  pdfBase64: string;
  pdfFilename: string;
}

interface FollowUpResponse {
  answer: string;
}

type ResumeState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; url: string; filename: string };

interface ResumeOperation {
  controller: AbortController;
  url?: string;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function getAttachmentFilename(header: string | null): string | undefined {
  const encoded = header?.match(/;\s*filename\*=UTF-8''([^;"\s]+)\s*$/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      // Use the ordinary filename if the extended value is malformed.
    }
  }
  return header?.match(/;\s*filename="([^"]+)"/i)?.[1];
}

const Dashboard = () => {
  const [coverLetter, setCoverLetter] = useState('');
  const [generatedLetter, setGeneratedLetter] = useState<{
    jobDescription: string;
    coverLetter: string;
  }>();
  const [pdfFilename, setPdfFilename] = useState('Cover Letter.pdf');
  const [naturalLanguageQuery, setNaturalLanguageQuery] = useState('');
  const [followUpQuestion, setFollowUpQuestion] = useState('');
  const [followUpAnswer, setFollowUpAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [followUpLoading, setFollowUpLoading] = useState(false);
  const [error, setError] = useState('');
  const [resume, setResume] = useState<ResumeState>({ status: 'idle' });
  const resumeOperation = useRef<ResumeOperation>();

  const releaseResume = useCallback(() => {
    const operation = resumeOperation.current;
    if (!operation) return;
    operation.controller.abort();
    if (operation.url) URL.revokeObjectURL(operation.url);
    resumeOperation.current = undefined;
  }, []);

  useEffect(() => releaseResume, [releaseResume]);

  const handleJobDescriptionChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    if (value === naturalLanguageQuery) return;
    releaseResume();
    setResume({ status: 'idle' });
    setNaturalLanguageQuery(value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setCoverLetter('');
    setGeneratedLetter(undefined);
    setPdfFilename('Cover Letter.pdf');
    setFollowUpQuestion('');
    setFollowUpAnswer('');

    try {
      const coverLetterResponse = await fetch('/api', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ naturalLanguageQuery }),
      });

      if (coverLetterResponse.status !== 200) {
        const parsedError: { err: string } = await coverLetterResponse.json();
        setError(parsedError.err);
      } else {
        const parsed: GenerateCoverLetterResponse =
          await coverLetterResponse.json();
        setCoverLetter(parsed.coverLetter);
        setGeneratedLetter({
          jobDescription: naturalLanguageQuery,
          coverLetter: parsed.coverLetter,
        });
        setPdfFilename(parsed.pdfFilename ?? 'Cover Letter.pdf');
      }
    } catch (_err) {
      setError('Error processing your request.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!coverLetter.trim()) {
      return;
    }

    setPdfLoading(true);
    setError('');

    try {
      const pdfResponse = await fetch('/api/pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          coverLetter,
          naturalLanguageQuery,
        }),
      });

      if (pdfResponse.status !== 200) {
        const parsedError: { err: string } = await pdfResponse.json();
        setError(parsedError.err);
        return;
      }

      const parsed: RenderPdfResponse = await pdfResponse.json();
      const binary = atob(parsed.pdfBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'application/pdf' });
      downloadBlob(blob, parsed.pdfFilename || pdfFilename);
    } catch (_err) {
      setError('Error building the PDF.');
    } finally {
      setPdfLoading(false);
    }
  };

  const handleFollowUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpQuestion.trim() || !coverLetter.trim()) {
      return;
    }

    setFollowUpLoading(true);
    setFollowUpAnswer('');
    setError('');

    try {
      const response = await fetch('/api/follow-up', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          question: followUpQuestion,
          jobDescription: naturalLanguageQuery,
          coverLetter,
        }),
      });

      if (response.status !== 200) {
        const parsedError: { err: string } = await response.json();
        setError(parsedError.err);
        return;
      }

      const parsed: FollowUpResponse = await response.json();
      setFollowUpAnswer(parsed.answer);
    } catch (_err) {
      setError('Error answering the application question.');
    } finally {
      setFollowUpLoading(false);
    }
  };

  const handleGenerateResume = async () => {
    if (!naturalLanguageQuery.trim() || resume.status === 'loading') return;
    releaseResume();
    const operation: ResumeOperation = { controller: new AbortController() };
    const { signal } = operation.controller;
    resumeOperation.current = operation;
    setResume({ status: 'loading' });
    const localDate = getLocalCalendarDate();
    const matchingCoverLetter = generatedLetter?.jobDescription === naturalLanguageQuery
      ? generatedLetter.coverLetter
      : undefined;
    try {
      const response = await fetch('/api/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          naturalLanguageQuery,
          localDate,
          coverLetter: matchingCoverLetter,
        }),
      });
      if (!response.ok) {
        const { err }: { err: string } = await response.json();
        if (!signal.aborted) setResume({ status: 'error', message: err });
        return;
      }
      const filename = getAttachmentFilename(
        response.headers.get('Content-Disposition'),
      ) ?? buildResumePdfFilename(localDate);
      const pdf = await response.blob();
      if (signal.aborted) return;
      if (!pdf.size || pdf.type !== 'application/pdf') {
        setResume({ status: 'error', message: 'The server did not return a resume PDF.' });
        return;
      }
      operation.url = URL.createObjectURL(pdf);
      setResume({ status: 'ready', url: operation.url, filename });
    } catch {
      if (!signal.aborted) setResume({ status: 'error', message: 'Could not generate the resume.' });
    }
  };

  return (
    <div className="container">
      <form onSubmit={handleSubmit}>
        <textarea
          value={naturalLanguageQuery}
          onChange={handleJobDescriptionChange}
          placeholder="Enter the job description here..."
          required
        />
        <button type="submit" disabled={loading}>
          {loading ? 'Generating...' : 'Generate Cover Letter'}
        </button>
        <button
          type="button"
          onClick={handleGenerateResume}
          disabled={!naturalLanguageQuery.trim() || resume.status === 'loading'}
        >
          {resume.status === 'loading' ? 'Building Resume...' : 'Generate Resume PDF'}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {resume.status === 'error' && <p className="error" role="alert">{resume.message}</p>}
      <div role="status">
        {resume.status === 'loading' && 'Building the one-page resume…'}
        {resume.status === 'ready' && 'Resume ready to preview and download.'}
      </div>
      {resume.status === 'ready' && (
        <section className="result" aria-labelledby="resume-preview-heading">
          <h2 id="resume-preview-heading">Resume Preview</h2>
          <div className="resume-preview-actions">
            <a className="download-link" href={resume.url} download={resume.filename}>
              Download PDF
            </a>
            <a href={resume.url} target="_blank" rel="noopener noreferrer">
              Open PDF in a new tab
            </a>
          </div>
          <object
            className="resume-pdf-preview"
            data={resume.url}
            type="application/pdf"
            aria-label="Resume PDF preview"
          >
            <p>Inline PDF preview is unavailable in this browser.</p>
          </object>
        </section>
      )}

      <div className="result">
        <h2>Cover Letter</h2>
        {coverLetter && (
          <>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={pdfLoading || !coverLetter.trim()}
            >
              {pdfLoading ? 'Building PDF...' : 'Download PDF'}
            </button>
            <textarea
              className="cover-letter-editor"
              value={coverLetter}
              onChange={(e) => setCoverLetter(e.target.value)}
              aria-label="Editable cover letter"
            />
            <section className="follow-up-section">
              <h2>Application Question</h2>
              <form onSubmit={handleFollowUpSubmit}>
                <textarea
                  value={followUpQuestion}
                  onChange={(e) => setFollowUpQuestion(e.target.value)}
                  placeholder="Why do you want to work here?"
                  aria-label="Application question"
                  required
                />
                <button type="submit" disabled={followUpLoading}>
                  {followUpLoading ? 'Answering...' : 'Generate Answer'}
                </button>
              </form>
              {followUpAnswer && (
                <textarea
                  className="follow-up-answer"
                  value={followUpAnswer}
                  onChange={(e) => setFollowUpAnswer(e.target.value)}
                  aria-label="Editable application answer"
                />
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
