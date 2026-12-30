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
      instructions: `Answer the question the way you'd say it out loud in an interview. Use first person, everyday words, and contractions where they'd come naturally. Get to the point in the first sentence.
Use 1–3 short sentences, usually 50 words or fewer. One sentence is enough if it answers the question. Follow any word or character limit in the question.
Use the job description and cover letter for facts, not phrasing. For “Why here?”, name one concrete thing about the work and why it appeals to you. Don't tack on a résumé recap. Mention past work only if it helps explain the answer. Don't invent experience, company facts, or motivations.
Say what people actually do instead of using phrases like “aligns with my interests,” “measurable impact,” or “apply that experience.” For example, if a transit app shows live arrivals: “I like that your app tells riders when the bus will actually show up, not just when it’s scheduled.”
Return only the answer. No headings, preamble, or em dashes.`,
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
