import { RegisterRow } from '../types';

interface Props {
  rows: RegisterRow[];
  language: 'hinglish' | 'benglish';
}

const COLUMNS = [
  'Visit Date', 'Name', 'Category', 'Month/Age', 'Weight', 'Height',
  'BP', 'Symptoms', 'Supplement', 'Referral', 'Next Visit', 'Status',
];

export default function RegisterTable({ rows, language }: Props) {
  const isUncertain = (row: RegisterRow, field: string) =>
    row.uncertainFields?.includes(field) ?? false;

  const cellClass = (row: RegisterRow, field: string, extra = '') =>
    `px-3 py-2 ${extra} ${isUncertain(row, field) ? 'bg-amber-100 text-amber-900 font-medium' : ''}`;

  return (
    <div className="bg-white rounded-lg shadow overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-100">
          <tr>
            {COLUMNS.map((h) => (
              <th
                key={h}
                className="px-3 py-2 text-left font-medium text-gray-600 whitespace-nowrap"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={12} className="text-center py-8 text-gray-400">
                {language === 'hinglish'
                  ? 'कोई entry नहीं — mic दबाकर बोलिये'
                  : 'কোনো entry নেই — mic টিপে বলুন'}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={row.id}
                className={`border-t ${row.isNew ? 'animate-flash bg-green-50' : ''} ${
                  row.status === 'Review' ? 'bg-amber-50' : ''
                }`}
              >
                <td className="px-3 py-2 whitespace-nowrap">{row.visitDate}</td>
                <td className={cellClass(row, 'beneficiary_name', 'font-medium')}>{row.name}</td>
                <td className={cellClass(row, 'category')}>{row.category}</td>
                <td className={cellClass(row, 'pregnancy_month') || cellClass(row, 'age_months')}>
                  {row.monthAge}
                </td>
                <td className={cellClass(row, 'weight_kg')}>{row.weightKg ?? ''}</td>
                <td className={cellClass(row, 'height_cm')}>{row.heightCm ?? ''}</td>
                <td className={cellClass(row, 'bp_status')}>{row.bpStatus}</td>
                <td className="px-3 py-2">{row.symptoms}</td>
                <td className="px-3 py-2">{row.supplement}</td>
                <td className="px-3 py-2">{row.referral}</td>
                <td className={cellClass(row, 'next_visit_date')}>{row.nextVisit}</td>
                <td className="px-3 py-2">
                  <span
                    className={`inline-block px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${
                      row.status === 'sample'
                        ? 'bg-blue-100 text-blue-700'
                        : row.status === 'Pending sync'
                          ? 'bg-slate-200 text-slate-700'
                          : row.status === 'Incomplete'
                            ? 'bg-amber-100 text-amber-700'
                            : row.status === 'Review'
                              ? 'bg-orange-100 text-orange-700'
                              : 'bg-green-100 text-green-700'
                    }`}
                  >
                    {row.status}
                  </span>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
