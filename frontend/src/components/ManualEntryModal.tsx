import { useState } from 'react';
import { ExtractionRecord, Language } from '../types';
import { LABELS } from '../state/i18n';

interface Props {
  language: Language;
  initialRecord?: ExtractionRecord | null;
  onSave: (record: ExtractionRecord) => void;
  onCancel: () => void;
}

export default function ManualEntryModal({ language, initialRecord, onSave, onCancel }: Props) {
  const t = LABELS[language];
  const [name, setName] = useState(initialRecord?.beneficiary_name || '');
  const [category, setCategory] = useState<NonNullable<ExtractionRecord['category']>>(
    initialRecord?.category || 'pregnant_woman'
  );
  const [monthOrAge, setMonthOrAge] = useState(
    initialRecord?.pregnancy_month?.toString() || initialRecord?.age_months?.toString() || ''
  );
  const [weight, setWeight] = useState(initialRecord?.weight_kg?.toString() || '');
  const [nextVisit, setNextVisit] = useState(initialRecord?.next_visit_date || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numMonthAge = monthOrAge ? parseInt(monthOrAge, 10) : null;
    const numWeight = weight ? parseFloat(weight) : null;

    const record: ExtractionRecord = {
      beneficiary_name: name.trim() || null,
      category,
      pregnancy_month: category === 'pregnant_woman' ? numMonthAge : null,
      age_months: category === 'child_under_6' ? numMonthAge : null,
      weight_kg: Number.isNaN(numWeight) ? null : numWeight,
      height_cm: initialRecord?.height_cm ?? null,
      bp_status: initialRecord?.bp_status ?? null,
      symptoms: initialRecord?.symptoms ?? [],
      supplements: initialRecord?.supplements ?? [],
      referral: initialRecord?.referral ?? { referred: false, to: null },
      next_visit_date: nextVisit.trim() || null,
      uncertain_fields: [],
      readback_text: '',
    };
    onSave(record);
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl shadow-2xl max-w-md w-full p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-800">{t.manualModalTitle}</h2>
          <button
            type="button"
            onClick={onCancel}
            className="text-gray-400 hover:text-gray-600 text-lg"
            aria-label={t.cancel}
          >
            ✕
          </button>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.fieldName}</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            required
            className="w-full border rounded-lg px-3 py-2 text-sm"
            placeholder="e.g. Sunita Devi"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.fieldCategory}</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as NonNullable<ExtractionRecord['category']>)}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          >
            <option value="pregnant_woman">{t.catPregnant}</option>
            <option value="lactating_mother">{t.catLactating}</option>
            <option value="child_under_6">{t.catChild}</option>
            <option value="adolescent_girl">{t.catAdolescent}</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {category === 'pregnant_woman' ? t.fieldPregMonth : t.fieldAgeMonths}
            </label>
            <input
              type="number"
              min={0}
              max={120}
              value={monthOrAge}
              onChange={(e) => setMonthOrAge(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">{t.fieldWeight}</label>
            <input
              type="number"
              step="0.1"
              min={0.5}
              max={200}
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">{t.fieldNextVisit}</label>
          <input
            type="date"
            value={nextVisit}
            onChange={(e) => setNextVisit(e.target.value)}
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm rounded-lg border text-gray-600 hover:bg-gray-50"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
          >
            {t.save}
          </button>
        </div>
      </form>
    </div>
  );
}
