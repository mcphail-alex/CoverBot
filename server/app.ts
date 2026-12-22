import express, { ErrorRequestHandler } from 'express';
import cors from 'cors';
import 'dotenv/config';

import { parseNaturalLanguageQuery } from './controllers/naturalLanguageController.js';
import {
  renderCoverLetterPdf,
} from './controllers/coverLetterPdfController.js';
import { answerFollowUpQuestion } from './controllers/followUpController.js';
import { queryOpenAI } from './controllers/openaiController.js';
import { downloadTailoredResume } from './controllers/resumeController.js';

import { buildCoverLetterPdfFilename } from './companyName.js';
import { ServerError } from './types';

const app = express();

app.use(cors());
app.use(express.json());

app.post(
  '/api',
  parseNaturalLanguageQuery,
  queryOpenAI,
  (req, res) => {
    const jobDescription =
      res.locals.naturalLanguageQuery ?? req.body?.naturalLanguageQuery ?? '';
    res.status(200).json({
      coverLetter: res.locals.coverLetter,
      pdfFilename: buildCoverLetterPdfFilename(
        typeof jobDescription === 'string' ? jobDescription : '',
        res.locals.coverLetter,
      ),
    });
  }
);

app.post('/api/pdf', renderCoverLetterPdf);
app.post('/api/follow-up', answerFollowUpQuestion);
app.post('/api/resume', downloadTailoredResume);

const errorHandler: ErrorRequestHandler = (
  err: ServerError,
  _req,
  res,
  _next
) => {
  const defaultErr: ServerError = {
    log: 'Express error handler caught unknown middleware error',
    status: 500,
    message: { err: 'An error occurred' },
  };
  const errorObj: ServerError = { ...defaultErr, ...err };
  console.log(errorObj.log);
  res.status(errorObj.status).json(errorObj.message);
};

app.use(errorHandler);

export default app;
