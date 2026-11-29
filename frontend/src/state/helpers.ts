import { ExtractionRecord, RegisterRow, Supplement } from '../types';

let rowCounter = 0;

export function recordToRow(
  rec: ExtractionRecord,
  status: string = 'complete'
): RegisterRow {
  rowCounter++;
  const monthAge = rec.pregnancy_month
    ? `${rec.pregnancy_month}m (pregnant)`
    : rec.age_months
      ? `${rec.age_months}m`
      : '';

  const symptoms = rec.symptoms.join(', ');
  const supplement = rec.supplements
    .map((s: Supplement) => `${s.type}${s.quantity ? ` x${s.quantity}` : ''}`)
    .join(', ');
  const referral =
    rec.referral && rec.referral.referred
      ? `Yes${rec.referral.to ? ` → ${rec.referral.to}` : ''}`
      : '';

  const categoryLabels: Record<string, string> = {
    pregnant_woman: 'Pregnant',
    lactating_mother: 'Lactating',
    child_under_6: 'Child <6',
    adolescent_girl: 'Adolescent',
  };

  return {
    id: `row-${Date.now()}-${rowCounter}`,
    visitDate: new Date().toISOString().split('T')[0],
    name: rec.beneficiary_name || '',
    category: rec.category ? categoryLabels[rec.category] || rec.category : '',
    monthAge,
    weightKg: rec.weight_kg,
    heightCm: rec.height_cm,
    bpStatus: rec.bp_status || '',
    symptoms,
    supplement,
    referral,
    nextVisit: rec.next_visit_date || '',
    status,
    uncertainFields: rec.uncertain_fields || [],
    isNew: true,
  };
}

export function checkPlausibilityClient(rec: ExtractionRecord): string[] {
  const flags: string[] = [];
  if (rec.weight_kg !== null && (rec.weight_kg < 2 || rec.weight_kg > 150)) {
    flags.push('weight_kg');
  }
  if (rec.pregnancy_month !== null && rec.pregnancy_month > 10) {
    flags.push('pregnancy_month');
  }
  if (rec.age_months !== null && rec.age_months > 72) {
    flags.push('age_months');
  }
  if (rec.next_visit_date) {
    const todayStr = new Date().toISOString().split('T')[0];
    if (rec.next_visit_date < todayStr) {
      flags.push('next_visit_date');
    }
  }
  return flags;
}

export function formatCategoryLabel(cat: string | null): string {
  const labels: Record<string, string> = {
    pregnant_woman: 'Pregnant',
    lactating_mother: 'Lactating',
    child_under_6: 'Child <6',
    adolescent_girl: 'Adolescent',
  };
  return cat ? labels[cat] || cat : '';
}
