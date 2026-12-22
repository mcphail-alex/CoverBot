import type { RequestHandler } from 'express';
import {
  buildResumePdfFilename,
  getLocalCalendarDate,
  isCalendarDate,
} from '../../shared/resumeFilename.js';
import { detectCompanyName } from '../companyName.js';
import {
  ResumeDoesNotFit,
  ResumeSetupError,
  generateTailoredResume,
} from '../tailoredResume.js';

export const downloadTailoredResume: RequestHandler = async (
  req,
  res,
  next,
) => {
  const { naturalLanguageQuery, localDate, coverLetter } = req.body ?? {};
  if (
    typeof naturalLanguageQuery !== 'string' ||
    !naturalLanguageQuery.trim()
  ) {
    res
      .status(400)
      .json({ err: 'Enter a job description to tailor your resume.' });
    return;
  }

  try {
    const date = isCalendarDate(localDate) ? localDate : getLocalCalendarDate();
    const company = detectCompanyName(
      naturalLanguageQuery,
      typeof coverLetter === 'string' ? coverLetter : undefined,
    );
    const pdf = await generateTailoredResume(naturalLanguageQuery);
    res.attachment(buildResumePdfFilename(date, company)).send(pdf);
  } catch (error) {
    const expected =
      error instanceof ResumeSetupError || error instanceof ResumeDoesNotFit;
    next({
      status: expected ? 422 : 500,
      log: `Resume generation failed: ${(error as Error).message}`,
      message: {
        err: expected
          ? error.message
          : 'Could not generate the resume. Check the template and resume bullet bank.',
      },
    });
  }
};
