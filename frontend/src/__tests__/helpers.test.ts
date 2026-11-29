import { describe, it, expect } from 'vitest';
import { recordToRow } from '../state/helpers';
import { ExtractionRecord } from '../types';

describe('recordToRow helper', () => {
  it('converts a pregnant_woman record', () => {
    const rec: ExtractionRecord = {
      beneficiary_name: 'Sunita Devi',
      category: 'pregnant_woman',
      pregnancy_month: 7,
      age_months: null,
      weight_kg: 52,
      height_cm: null,
      bp_status: 'normal',
      symptoms: [],
      supplements: [{ type: 'ifa', quantity: 30 }],
      referral: { referred: false, to: null },
      next_visit_date: '2026-12-10',
      uncertain_fields: [],
      readback_text: 'Sunita Devi, saat mahina pregnant, weight 52.',
    };

    const row = recordToRow(rec, 'sample');
    expect(row.name).toBe('Sunita Devi');
    expect(row.category).toBe('Pregnant');
    expect(row.monthAge).toContain('7m');
    expect(row.weightKg).toBe(52);
    expect(row.supplement).toContain('ifa');
    expect(row.supplement).toContain('x30');
    expect(row.status).toBe('sample');
  });

  it('converts a child record', () => {
    const rec: ExtractionRecord = {
      beneficiary_name: 'Raju',
      category: 'child_under_6',
      pregnancy_month: null,
      age_months: 24,
      weight_kg: 7.5,
      height_cm: null,
      bp_status: null,
      symptoms: ['fever'],
      supplements: [],
      referral: { referred: false, to: null },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: 'Raju, 24 months.',
    };

    const row = recordToRow(rec, 'complete');
    expect(row.name).toBe('Raju');
    expect(row.category).toBe('Child <6');
    expect(row.monthAge).toBe('24m');
    expect(row.symptoms).toBe('fever');
    expect(row.status).toBe('complete');
  });

  it('handles referral', () => {
    const rec: ExtractionRecord = {
      beneficiary_name: 'Sabina',
      category: 'pregnant_woman',
      pregnancy_month: 3,
      age_months: null,
      weight_kg: null,
      height_cm: null,
      bp_status: 'high',
      symptoms: [],
      supplements: [],
      referral: { referred: true, to: 'PHC' },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: 'Sabina.',
    };

    const row = recordToRow(rec);
    expect(row.referral).toContain('Yes');
    expect(row.referral).toContain('PHC');
  });

  it('handles empty record gracefully', () => {
    const rec: ExtractionRecord = {
      beneficiary_name: null,
      category: null,
      pregnancy_month: null,
      age_months: null,
      weight_kg: null,
      height_cm: null,
      bp_status: null,
      symptoms: [],
      supplements: [],
      referral: { referred: false, to: null },
      next_visit_date: null,
      uncertain_fields: [],
      readback_text: '',
    };

    const row = recordToRow(rec);
    expect(row.name).toBe('');
    expect(row.category).toBe('');
    expect(row.monthAge).toBe('');
  });
});
