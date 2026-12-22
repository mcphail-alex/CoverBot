const INVALID_FILENAME_CHARS = /[\\/:*?"<>|\p{Cc}]/gu;
const URL_LIKE = /^(?:www\b|[a-z][a-z\d+.-]*:\/\/)|\b[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.[\p{L}]{2,}(?=[/?#\s.,;:!?]|$)/iu;
const GENERIC_AUDIENCE = /^(?:(?:(?:hiring|recruiting|recruitment|engineering|selection|talent(?: acquisition)?) )?(?:manager|team|committee|department)|recruiter|to whom it may concern)$/i;
const GENERIC_COMPANY = /^(?:company|employer|organization|us|you|role|job|position|opportunity|(?:confidential|undisclosed|unknown)(?: company| employer)?|not (?:listed|specified|disclosed|provided)|n\/?a)$/i;

const SALUTATION_SUFFIXES = [
  ' hiring committee',
  ' hiring team',
  ' engineering team',
  ' recruiting team',
  ' recruitment team',
  ' team',
];

function isGenericName(name: string): boolean {
  const phrase = name.replace(/^the /i, '').replace(/[.!?]$/, '');
  return GENERIC_AUDIENCE.test(phrase) || GENERIC_COMPANY.test(phrase) ||
    /^(?:a|an|our|your|this|we|you|they|us)\s/i.test(phrase);
}

function normalizeSalutationAudience(audience: string): string | undefined {
  let name = audience.replace(/^the\s+/i, '').replace(/\s+/g, ' ').trim();

  if (isGenericName(name)) {
    return undefined;
  }

  for (const suffix of SALUTATION_SUFFIXES) {
    if (name.toLowerCase().endsWith(suffix)) {
      name = name.slice(0, -suffix.length).trim();
      break;
    }
  }

  return normalizeCompanyName(name);
}

function normalizeCompanyName(raw: string): string | undefined {
  const candidate = raw.replace(/\s+/g, ' ').trim();
  if (candidate.length > 50 || URL_LIKE.test(candidate) || isGenericName(candidate)) {
    return undefined;
  }
  const name = candidate.replace(INVALID_FILENAME_CHARS, '').trim();
  return name.length >= 2 && /\p{L}/u.test(name) && !URL_LIKE.test(name) && !isGenericName(name)
    ? name
    : undefined;
}

/**
 * Company name from the model salutation, e.g. "Dear SSL Store Hiring Team,".
 */
export function extractCompanyFromSalutation(coverLetter: string): string | undefined {
  const text = coverLetter.replace(/\r\n/g, '\n').trim();
  if (!text) {
    return undefined;
  }

  const patterns = [
    /^Dear\s+(.+?)\s*,\s*(?:\n|$)/im,
    /^Dear\s+(.+?)\s*,/im,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    const audience = match?.[1]?.trim();
    if (!audience) {
      continue;
    }
    const company = normalizeSalutationAudience(audience);
    if (company) {
      return company;
    }
  }

  return undefined;
}

/**
 * Fallback: best-effort company name from a pasted job description.
 */
export function extractCompanyName(jobDescription: string): string | undefined {
  const text = jobDescription.replace(/\r\n/g, '\n').trim();
  if (!text) {
    return undefined;
  }

  for (const [, candidate] of text.matchAll(/^(?:company|employer)[ \t]*:[ \t]*([^\n]+)$/gim)) {
    const company = normalizeCompanyName(candidate);
    if (company) return company;
  }

  const name = String.raw`([\p{L}\d][\p{L}\d&.'’ \-]{1,49}?)`;
  const role = 'engineer|developer|designer|manager|analyst|architect|scientist|specialist|director|lead';
  // A sentence period is a delimiter; dots inside a domain aren't.
  const end = String.raw`(?=[ \t]*(?:,|\.(?=\s|$)|!| -| powered by| as | for | we |$))`;
  const patterns = [
    new RegExp(String.raw`^${name}[ \t]+is[ \t]+(?:hiring|looking|seeking)\b`, 'gimu'),
    new RegExp(String.raw`\b(?:role|position|opportunity)[ \t]+(?:at|with)[ \t]+(?:the[ \t]+)?${name}${end}`, 'gimu'),
    new RegExp(String.raw`^(?:[^\n]{0,80}\b(?:${role})[ \t]+)?at[ \t]+(?:the[ \t]+)?${name}${end}`, 'gimu'),
    new RegExp(String.raw`(?:^about|\bjoin)[ \t]+(?:the[ \t]+)?${name}${end}`, 'gimu'),
    new RegExp(String.raw`^${name}[ \t]*\|[^\n]*\b(?:${role})\b`, 'gimu'),
  ];

  for (const pattern of patterns) {
    for (const [, candidate] of text.matchAll(pattern)) {
      // Without a company label, prefer a name-like first word over prose.
      if (!/^\p{Ll}*[\p{Lu}\p{Lt}\p{Lo}\d]/u.test(candidate)) continue;
      const company = normalizeCompanyName(candidate);
      if (company) {
        return company;
      }
    }
  }

  return undefined;
}

export function detectCompanyName(jobDescription: string, coverLetter?: string): string | undefined {
  return (coverLetter ? extractCompanyFromSalutation(coverLetter) : undefined) ??
    extractCompanyName(jobDescription);
}

export function buildCoverLetterPdfFilename(
  jobDescription: string,
  coverLetter?: string,
): string {
  const company = detectCompanyName(jobDescription, coverLetter);

  if (!company) {
    return 'Cover Letter.pdf';
  }
  return `Cover Letter - ${company}.pdf`;
}
