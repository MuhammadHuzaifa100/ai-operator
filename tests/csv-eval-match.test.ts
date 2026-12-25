import { describe, expect, test } from 'bun:test';
import { toCsv, csvCell } from '@/lib/csv';
import { matchField, normalizeText, scoreAskSample } from '@/evals/run';

describe('csv', () => {
  test('quotes commas, quotes and newlines', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('he said "hi"')).toBe('"he said ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  test('null becomes an empty cell and objects become JSON', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });

  test('builds a full CSV with a header row', () => {
    const csv = toCsv(['Field', 'Value'], [['Vendor', 'Kestrel, Print & Copy'], ['Total', 635.25], ['Tax', null]]);
    expect(csv).toBe('Field,Value\r\nVendor,"Kestrel, Print & Copy"\r\nTotal,635.25\r\nTax,\r\n');
  });
});

describe('eval text matching', () => {
  test('normalizeText ignores case, commas, emphasis and extra spaces', () => {
    expect(normalizeText('  **$4,622.40** ')).toBe('$4622.40');
    expect(normalizeText('Senior   Data\nAnalyst')).toBe('senior data analyst');
  });

  test('numbers match within 0.01', () => {
    expect(matchField(4622.4, 4622.4)).toBe(true);
    expect(matchField(4622.4, 4622.409)).toBe(true);
    expect(matchField(4622.4, 4622.5)).toBe(false);
    expect(matchField(2100, 0)).toBe(false);
  });

  test('null expected means the value must not be invented', () => {
    expect(matchField(null, null)).toBe(true);
    expect(matchField(null, '')).toBe(true);
    expect(matchField(null, 'USD')).toBe(false);
    expect(matchField(null, 0)).toBe(false);
  });

  test('{contains} checks every phrase', () => {
    expect(matchField({ contains: ['Lahore', '1.4%'] }, 'The Lahore depot had a 1.4% damage rate.')).toBe(true);
    expect(matchField({ contains: ['Lahore', '1.4%'] }, 'The Multan depot had a 1.4% damage rate.')).toBe(false);
    expect(matchField({ contains: ['ISOH', '2020'] }, 1240)).toBe(false);
  });

  test('string arrays are order-insensitive; object arrays keep their order', () => {
    expect(matchField(['SQL', 'Python'], ['python', 'sql'])).toBe(true);
    expect(matchField(['SQL', 'Python'], ['python'])).toBe(false);
    const a = { description: 'Standing desk', quantity: 4, unitPrice: 420, amount: 1680 };
    const b = { description: 'Desk lamp', quantity: 20, unitPrice: 19, amount: 380 };
    expect(matchField([a, b], [a, b])).toBe(true);
    expect(matchField([a, b], [b, a])).toBe(false);
    expect(matchField([a, b], [{ ...a, quantity: 5 }, b])).toBe(false);
  });

  test('nested objects are compared field by field', () => {
    expect(matchField({ description: 'Diesel, litres', quantity: 4200 }, { description: 'diesel litres', quantity: 4200 })).toBe(
      true,
    );
    expect(matchField({ description: 'Diesel, litres', quantity: 4200 }, { description: 'Diesel, litres', quantity: 42 })).toBe(
      false,
    );
  });
});

describe('scoreAskSample', () => {
  const sample = { answer: ['94.2%', 'on-time'], source: 'q3-ops-report.pdf', page: 2 };

  test('passes when the answer has every phrase and the citation matches file + page', () => {
    const res = scoreAskSample(sample, {
      refused: false,
      answer: 'On-time delivery reached 94.2% in Q3 [2].',
      citations: [{ documentName: 'q3-ops-report.pdf', page: 2 }],
    });
    expect(res.ok).toBe(true);
  });

  test('fails when the answer refuses', () => {
    const res = scoreAskSample(sample, { refused: true, answer: "I don't know.", citations: [] });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('don');
  });

  test('fails when a phrase is missing', () => {
    const res = scoreAskSample(sample, {
      refused: false,
      answer: 'Delivery was good [2].',
      citations: [{ documentName: 'q3-ops-report.pdf', page: 2 }],
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('94.2%');
  });

  test('fails when the page is wrong even if the file is right', () => {
    const res = scoreAskSample(sample, {
      refused: false,
      answer: 'On-time delivery was 94.2% [1].',
      citations: [{ documentName: 'q3-ops-report.pdf', page: 1 }],
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('cited');
  });

  test('fails when the file is wrong', () => {
    const res = scoreAskSample({ answer: '7 years', source: 'resume.pdf' }, {
      refused: false,
      answer: 'Ayesha has 7 years of experience [1].',
      citations: [{ documentName: 'other.pdf', page: 1 }],
    });
    expect(res.ok).toBe(false);
  });
});
