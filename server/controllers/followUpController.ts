import { RequestHandler } from 'express';
import { DEFAULT_OPENAI_MODEL, getOpenAIClient } from '../openaiClient.js';
import { ServerError } from '../types';

type FollowUpRequest = {
  question?: unknown;
  jobDescription?: unknown;
  coverLetter?: unknown;
};

const invalidRequest = (log: string): ServerError => ({
  log,
  status: 400,
  message: {
    err: 'A question, job description, and cover letter are required',
  },
});

export const answerFollowUpQuestion: RequestHandler<
  unknown,
  unknown,
  FollowUpRequest
> = async (req, res, next) => {
  const { question, jobDescription, coverLetter } = req.body ?? {};

  if (typeof question !== 'string' || !question.trim()) {
    return next(invalidRequest('Follow-up question was not provided'));
  }
  if (typeof jobDescription !== 'string' || !jobDescription.trim()) {
    return next(invalidRequest('Follow-up job description was not provided'));
  }
  if (typeof coverLetter !== 'string' || !coverLetter.trim()) {
    return next(invalidRequest('Follow-up cover letter was not provided'));
  }

  try {
    const client = getOpenAIClient();
    const response = await client.responses.create({
      model: DEFAULT_OPENAI_MODEL,
      instructions: `Write a direct, plain-spoken answer to a job application question in the applicant's first-person voice.

Style:
- Answer the question in the first sentence. Do not restate the question.
- Use 2-4 short sentences and 60-120 words unless the question clearly calls for less.
- Use simple, specific language. Sound like a person, not a marketing document.
- Include one concrete connection to the company or role and one relevant fact from the applicant's experience when useful.
- Avoid filler, clichés, buzzwords, and generic enthusiasm.
- Do not use em dashes.
- Avoid phrases such as "I am excited about the opportunity," "I am passionate about," "aligns with my values," "resonates with me," "unique opportunity," "dynamic team," and "leverage my skills."

Accuracy:
- Use only facts supported by the supplied cover letter and job description.
- Do not invent experience, credentials, metrics, company facts, or personal motivations.

Output only the answer. Do not add a heading, preface, commentary, bullets, or quotation marks.`,
      input: `JOB DESCRIPTION:
${jobDescription}

COVER LETTER:
${coverLetter}

APPLICATION QUESTION:
${question}`,
      reasoning: { effort: 'low' },
      max_output_tokens: 250,
    });

    const answer = response.output_text?.trim();
    if (!answer) {
      const error: ServerError = {
        log: 'OpenAI did not return a follow-up answer',
        status: 500,
        message: { err: 'OpenAI did not return an answer' },
      };
      return next(error);
    }

    res.status(200).json({ answer });
    return;
  } catch (err) {
    const error: ServerError = {
      log: `Follow-up question failed: ${(err as Error).message}`,
      status: 500,
      message: { err: 'An error occurred while answering the question' },
    };
    return next(error);
  }
};
