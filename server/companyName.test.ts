import {
  buildCoverLetterPdfFilename,
  extractCompanyFromSalutation,
  extractCompanyName,
} from './companyName';

describe('extractCompanyFromSalutation', () => {
  it('extracts company from a standard salutation', () => {
    const letter = `Dear SSL Store Hiring Team,

I am excited to apply.`;

    expect(extractCompanyFromSalutation(letter)).toBe('SSL Store');
  });

  it('extracts company from an engineering team salutation', () => {
    const letter = `Dear Lattice Engineering Team,

Hello.`;

    expect(extractCompanyFromSalutation(letter)).toBe('Lattice');
  });

  it('does not treat URL fragments as company names', () => {
    expect(extractCompanyFromSalutation('Dear www,\n\nBody')).toBeUndefined();
  });

  it.each(['Hiring Manager', 'Recruiting Team', 'the Talent Acquisition Team'])(
    'does not treat a generic salutation as a company: %s',
    (audience) => {
      expect(extractCompanyFromSalutation(`Dear ${audience},\n\nBody`)).toBeUndefined();
    },
  );
});

describe('extractCompanyName', () => {
  it('extracts company from "role at Company" phrasing', () => {
    const job = `Senior Software Engineer at the SSL Store, powered by DigiCert.
We are looking for...`;
    expect(extractCompanyName(job)).toBe('SSL Store');
  });

  it('extracts company from "Company is hiring" phrasing', () => {
    expect(extractCompanyName('Lattice is hiring a Software Engineer.')).toBe(
      'Lattice',
    );
  });

  it('extracts an explicitly labeled company over other companies mentioned', () => {
    expect(extractCompanyName('Engineer at Staffing Firm\nCompany: 星光')).toBe('星光');
  });

  it('extracts the company from a named invitation', () => {
    expect(extractCompanyName('We would love for you to join Lattice as an engineer.')).toBe('Lattice');
  });

  it.each([
    'Apply at www.sslstore.com for this role',
    'Engineering role at careers.example.com.',
    'Company: www.example.com.',
    'Company: https://example.com/careers',
    'Company: Not disclosed',
    'Developer role at a fast-growing startup.',
    'Apply at our careers portal.',
    'About the company\nWe are a passionate team.',
    'About Us\nWe are a small team.',
    'About the Role\nWe are hiring an engineer.',
    'At the forefront of AI, our team is growing.',
    'The company is hiring an engineer.',
    'Meet us at AWS re:Invent.',
  ])('does not guess a company from "%s"', (job) => {
    expect(extractCompanyName(job)).toBeUndefined();
  });
});

describe('buildCoverLetterPdfFilename', () => {
  it('prefers the salutation over the job description', () => {
    expect(
      buildCoverLetterPdfFilename(
        'Apply at www.sslstore.com',
        'Dear SSL Store Hiring Team,\n\nBody',
      ),
    ).toBe('Cover Letter - SSL Store.pdf');
  });

  it('includes the company name from the job description when salutation is missing', () => {
    expect(
      buildCoverLetterPdfFilename(
        'Senior Software Engineer at the SSL Store, powered by DigiCert.',
      ),
    ).toBe('Cover Letter - SSL Store.pdf');
  });

  it('uses the job description when the salutation is generic', () => {
    expect(
      buildCoverLetterPdfFilename('Engineer at Acme', 'Dear Hiring Manager,\n\nBody'),
    ).toBe('Cover Letter - Acme.pdf');
  });

  it('falls back when company is unknown', () => {
    expect(buildCoverLetterPdfFilename('generic job post')).toBe(
      'Cover Letter.pdf',
    );
  });
});
