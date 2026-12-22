# CoverBot: AI Cover Letter Generator

CoverBot drafts tailored cover letters, resumes, and answers to application questions. It uses a local resume or a private Google Docs bullet bank as the source for your experience.

## Setup

1. Install Node.js 22 or later, then run `npm ci`.
2. Create a `.env` file in the project root:

   ```dotenv
   OPENAI_API_KEY=your_api_key_here
   OPENAI_MODEL=gpt-6-astra
   ```

   Set `OPENAI_MODEL` explicitly to select Astra. `OPEN_AI_KEY` is still accepted for older setups.
3. Configure the [Google Docs bullet bank](#google-docs-bullet-bank), or put a UTF-8 resume or bullet bank at `server/data/resume.txt`. The app also picks up a single `.txt` file in that folder automatically. Set `RESUME_PATH` in `.env` to select a different local file.
4. Run `npm start` and open [http://localhost:8080](http://localhost:8080). The dev server reloads for backend code changes, but saving a cover letter does not restart it.

### Google Docs bullet bank

1. Create a Google Doc with one accomplishment per bullet. Group the bullets under company, role, or project headings so CoverBot can attribute them correctly.
2. In the same Google Cloud project, [enable the Google Docs API](https://console.cloud.google.com/apis/library/docs.googleapis.com) and [create a service account](https://console.cloud.google.com/iam-admin/serviceaccounts). No project role is needed for reading the Doc.
3. Share the Doc (or its regular Drive folder) with the service account email as a **Viewer**. The Doc can stay **Restricted**. Sharing a Gemini project alone does not grant access to its source Docs.
4. For a local JSON key, go to the service account's **Keys → Add key → Create new key → JSON**. Save it outside the checkout or under the ignored `.credentials/` directory. Add the key's absolute path and the Doc's URL or ID to `.env`:

   ```dotenv
   GOOGLE_APPLICATION_CREDENTIALS="/absolute/path/to/CoverBot/.credentials/google-service-account.json"
   RESUME_GOOGLE_DOC="https://docs.google.com/document/d/your-document-id/edit"
   ```

   `GOOGLE_APPLICATION_CREDENTIALS` is a file path, not the contents of the key. If you already have [Application Default Credentials](https://cloud.google.com/docs/authentication/provide-credentials-adc) configured with access to the Doc, you can omit it.
5. Restart CoverBot after changing `.env`. CoverBot reads the latest Doc on every cover-letter generation and sends its text and the job description to OpenAI. If it can't read a configured Doc, it reports an error. Remove `RESUME_GOOGLE_DOC` to switch back to the local source.

CoverBot reads one bullet bank and does not edit your Google Docs.

### Tailored resume PDF

1. For a live template, share the old resume Doc with the same service account as a **Viewer**, [enable the Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in the same project, and set `RESUME_TEMPLATE_GOOGLE_DOC` in `.env` to the old resume Doc URL or ID. This is separate from `RESUME_GOOGLE_DOC`, which points to the bullet bank. Restart after changing `.env`; CoverBot exports the latest template on each run.
   - To use a local template instead, leave `RESUME_TEMPLATE_GOOGLE_DOC` unset and download the old resume via **File → Download → Microsoft Word (.docx)**. Save it as `server/data/resume-template.docx`, or point `RESUME_TEMPLATE_PATH` at the exported file.
2. Put at least one real list bullet (or a bullet character followed by a space) under each job heading. CoverBot reuses that job's bullet formatting when there is room for additional relevant bullets. Use a heading such as **Open Source Projects** for the optional projects section.
3. Install [LibreOffice](https://www.libreoffice.org/download/download-libreoffice/) (`brew install --cask libreoffice` on macOS with Homebrew) and make sure the template fonts are installed. CoverBot uses `soffice` on Linux and the standard LibreOffice app location on macOS; set `RESUME_SOFFICE_PATH` to an absolute executable path for other installations.
4. Paste a job description and click **Generate Resume PDF**. CoverBot ranks every template bullet and gives open-source projects a small boost. It fits the strongest evidence first, then tries to use any remaining space for relevant supporting bullets and individual projects. It keeps the last verified one-page PDF if an addition overflows or no relevant content fits. It keeps every job and at least two distinct bullets per job when available. If the required content won't fit, it shows an error without shrinking the font, changing spacing or margins, or cutting off text.

CoverBot sends the bullets and headings to OpenAI for ranking; the model returns bullet IDs and relevance scores only. CoverBot copies the existing wording from the bank or template without rewriting, shortening, splitting, or combining bullets. The original template stays unchanged, and LibreOffice renders the PDF locally.

## Usage

1. Paste a job description and click **Generate Cover Letter**.
2. Edit the draft in the browser. **Download PDF** renders the edited text on the letterhead with the standard sign-off. The export is one page and uses the company name in the filename when detected.
3. After generation, the **Application Question** section appears. Enter a question such as “Why do you want to work here?” and click **Generate Answer**. CoverBot uses the job description and the current cover letter to draft an answer you can edit.
4. Click **Generate Resume PDF** with or without a cover letter. Review the final PDF inline (or open it in a new tab), then click **Download PDF** in the resume preview to save that same file. The download is named `Alex McPhail - YYYY-MM-DD - Company.pdf` using your local date. If CoverBot cannot detect the company, it leaves out that part of the filename.

## Development

- Run `npm test` for the Jest suite.
- Run `npx tsc --noEmit` to check TypeScript.
