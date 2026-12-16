import React, { useState } from 'react';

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

const Dashboard = () => {
  const [coverLetter, setCoverLetter] = useState('');
  const [pdfFilename, setPdfFilename] = useState('Cover Letter.pdf');
  const [naturalLanguageQuery, setNaturalLanguageQuery] = useState('');
  const [followUpQuestion, setFollowUpQuestion] = useState('');
  const [followUpAnswer, setFollowUpAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [followUpLoading, setFollowUpLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setCoverLetter('');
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
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = parsed.pdfFilename || pdfFilename;
      link.click();
      URL.revokeObjectURL(url);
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

  return (
    <div className="container">
      <form onSubmit={handleSubmit}>
        <textarea
          value={naturalLanguageQuery}
          onChange={(e) => setNaturalLanguageQuery(e.target.value)}
          placeholder="Enter the job description here..."
          required
        />
        <button type="submit" disabled={loading}>
          {loading ? 'Generating...' : 'Generate Cover Letter'}
        </button>
      </form>
      {error && <p className="error">{error}</p>}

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
