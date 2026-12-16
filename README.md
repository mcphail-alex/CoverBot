# CoverBot: AI Cover Letter Generator

CoverBot drafts tailored cover letters and answers to application questions. It uses a local resume or a private Google Docs bullet bank as the source for your experience.

## Setup

1. Install Node.js 22 or later, then run `npm ci`.
2. Create a `.env` file in the project root:

   ```dotenv
   OPENAI_API_KEY=your_api_key_here
   OPENAI_MODEL=gpt-6-astra
   ```

   Set `OPENAI_MODEL` explicitly to select Astra. `OPEN_AI_KEY` is still accepted for older setups.
3. Configure the [Google Docs bullet bank](#google-docs-bullet-bank), or put a UTF-8 resume or bullet bank at `server/data/resume.txt`. The app also picks up a single `.txt` file in that folder automatically. Set `RESUME_PATH` in `.env` to select a different local file.
4. Run `npm start` and open [http://localhost:8080](http://localhost:8080).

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

CoverBot reads one bullet bank today. It does not edit your Google Docs or use a separate resume template.

## Usage

1. Paste a job description and click **Generate Cover Letter**.
2. Edit the draft in the browser. **Download PDF** renders the edited text on the letterhead with the standard sign-off. The export is one page and uses the company name in the filename when detected.
3. After generation, the **Application Question** section appears. Enter a question such as “Why do you want to work here?” and click **Generate Answer**. CoverBot uses the job description and the current cover letter to draft an answer you can edit.

## Development

- Run `npm test` for the Jest suite.
- Run `npx tsc --noEmit` to check TypeScript.
