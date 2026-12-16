import fs from 'fs';
import { Request, Response, NextFunction } from 'express';
import { queryOpenAI } from './openaiController';

jest.mock('fs');
jest.mock('openai', () => {
  const mOpenAI = {
    responses: {
      create: jest.fn(),
    },
  };
  return {
    __esModule: true,
    default: jest.fn(() => mOpenAI),
  };
});

jest.mock('../openaiClient.js', () => ({
  getOpenAIClient: jest.fn(),
  DEFAULT_OPENAI_MODEL: 'gpt-6-astra',
}));

jest.mock('../resumeSource.js', () => ({
  loadResumeExperience: jest.fn(),
}));

import { getOpenAIClient } from '../openaiClient.js';
import { loadResumeExperience } from '../resumeSource.js';

describe('queryOpenAI', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;
  let mockCreate: jest.Mock;

  beforeEach(() => {
    req = {};
    res = { locals: {} };
    next = jest.fn();
    mockCreate = jest.fn();
    (getOpenAIClient as jest.Mock).mockReturnValue({
      responses: { create: mockCreate },
    });
    jest.clearAllMocks();
    jest.mocked(loadResumeExperience).mockResolvedValue('- Built developer tools');
    (fs.existsSync as jest.Mock).mockReturnValue(false);
    (fs.writeFileSync as jest.Mock).mockImplementation(() => undefined);
    process.env.OPENAI_API_KEY = 'test-key';
  });

  it('should return an error if no naturalLanguageQuery is provided', async () => {
    await queryOpenAI(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledWith({
      log: 'OpenAI query middleware did not receive a job description',
      status: 500,
      message: { err: 'An error occurred before querying OpenAI' },
    });
  });

  it('should return an error if OpenAI does not return a cover letter', async () => {
    res.locals!.naturalLanguageQuery = 'Senior engineer role at Acme';
    mockCreate.mockResolvedValue({ output_text: '   ' });

    await queryOpenAI(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        log: 'OpenAI did not return a cover letter',
        status: 500,
        message: { err: 'An error occurred while querying OpenAI' },
      }),
    );
  });

  it('should set res.locals.coverLetter if OpenAI returns text', async () => {
    res.locals!.naturalLanguageQuery = 'Senior engineer role at Acme';
    mockCreate.mockResolvedValue({
      output_text: 'Dear Hiring Manager,\n\nI am excited to apply.\n',
    });

    await queryOpenAI(req as Request, res as Response, next);

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-6-astra',
        instructions: expect.stringContaining('select the most relevant accomplishments'),
        input: JSON.stringify({
          jobDescription: 'Senior engineer role at Acme',
          experience: '- Built developer tools',
        }),
        reasoning: { effort: 'low' },
        max_output_tokens: 650,
      }),
    );
    expect(res.locals!.coverLetter).toContain('Dear Hiring Manager');
    expect(next).toHaveBeenCalledWith();
  });

  it('should return an error if OpenAI throws an error', async () => {
    res.locals!.naturalLanguageQuery = 'Senior engineer role at Acme';
    mockCreate.mockRejectedValue(new Error('OpenAI error'));

    await queryOpenAI(req as Request, res as Response, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        log: 'OpenAI query failed: OpenAI error',
        status: 500,
        message: { err: 'An error occurred while querying OpenAI' },
      }),
    );
  });

  it('should return an error without querying OpenAI if the experience cannot be loaded', async () => {
    res.locals!.naturalLanguageQuery = 'Senior engineer role at Acme';
    jest.mocked(loadResumeExperience).mockRejectedValueOnce(new Error('Source unavailable'));

    await queryOpenAI(req as Request, res as Response, next);

    expect(mockCreate).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        log: expect.stringContaining('Failed to load resume experience'),
        status: 500,
        message: {
          err: expect.stringContaining('Could not load resume experience'),
        },
      }),
    );
  });
});
