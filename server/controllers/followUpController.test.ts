import { NextFunction, Request, Response } from 'express';
import { getOpenAIClient } from '../openaiClient.js';
import { answerFollowUpQuestion } from './followUpController';

jest.mock('../openaiClient.js', () => ({
  getOpenAIClient: jest.fn(),
  DEFAULT_OPENAI_MODEL: 'gpt-6-astra',
}));

describe('answerFollowUpQuestion', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;
  let mockCreate: jest.Mock;

  beforeEach(() => {
    mockCreate = jest.fn();
    (getOpenAIClient as jest.Mock).mockReturnValue({
      responses: { create: mockCreate },
    });
    req = {
      body: {
        question: 'Why do you want to work here?',
        jobDescription: 'Acme builds developer tools.',
        coverLetter: 'Dear Acme Team,\n\nI build developer tools.',
      },
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    next = jest.fn();
  });

  it('asks for a short, conversational answer using all supplied context', async () => {
    mockCreate.mockResolvedValue({
      output_text: 'I want to help Acme build useful developer tools.',
    });

    await answerFollowUpQuestion(
      req as Request,
      res as Response,
      next,
    );

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-6-astra',
        instructions: expect.stringContaining('usually 50 words or fewer'),
        reasoning: { effort: 'low' },
        max_output_tokens: 250,
      }),
    );
    const [{ instructions, input }] = mockCreate.mock.calls[0];
    expect(instructions).toContain("the way you'd say it out loud");
    expect(instructions).toContain('One sentence is enough');
    expect(instructions).toContain('for facts, not phrasing');
    expect(instructions).toContain("Don't tack on a résumé recap");
    expect(instructions).toContain("Don't invent experience");
    expect(input).toContain(req.body.question);
    expect(input).toContain(req.body.jobDescription);
    expect(input).toContain(req.body.coverLetter);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      answer: 'I want to help Acme build useful developer tools.',
    });
  });

  it('rejects a missing question', async () => {
    req.body.question = '';

    await answerFollowUpQuestion(
      req as Request,
      res as Response,
      next,
    );

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 400,
      }),
    );
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('handles an empty model response', async () => {
    mockCreate.mockResolvedValue({ output_text: '' });

    await answerFollowUpQuestion(
      req as Request,
      res as Response,
      next,
    );

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 500,
        message: { err: 'OpenAI did not return an answer' },
      }),
    );
  });
});
