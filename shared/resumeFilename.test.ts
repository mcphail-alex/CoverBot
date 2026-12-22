import {
  buildResumePdfFilename,
  getLocalCalendarDate,
  isCalendarDate,
} from './resumeFilename';

describe('resume filenames', () => {
  it('uses the local date at both ends of a calendar day', () => {
    expect(getLocalCalendarDate(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
    expect(getLocalCalendarDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('accepts valid calendar dates only', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2026-2-1')).toBe(false);
    expect(isCalendarDate('2026-02-01T00:00:00Z')).toBe(false);
  });

  it('omits the company segment when the company is unknown', () => {
    expect(buildResumePdfFilename('2026-01-05')).toBe('Alex McPhail - 2026-01-05.pdf');
  });
});
