import { MatchInfoDetails } from '../types/cricket';

export function MatchInfoPanel({ info }: { info: MatchInfoDetails }) {
  const rows = [
    { label: 'Series', value: info.series },
    { label: 'Match', value: info.matchNumber },
    { label: 'Date & Time', value: info.dateTime },
    { label: 'Toss', value: info.toss },
    { label: 'Venue', value: `${info.venue}, ${info.city}` },
    { label: 'Capacity', value: info.capacity },
    { label: 'Umpires', value: info.umpires.join(', ') },
    { label: 'Third Umpire', value: info.thirdUmpire },
    { label: 'Match Referee', value: info.matchReferee },
    { label: 'Weather', value: info.weather },
  ];

  return (
    <div className="space-y-6">
      <dl className="divide-y divide-[#1E2C45]/70 border border-[#1E2C45] rounded-xl overflow-hidden">
        {rows.map((row) => (
          <div
            key={row.label}
            className="grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4 px-4 py-3 text-sm bg-[#0D1524]"
          >
            <dt className="text-slate-400 font-medium">{row.label}</dt>
            <dd className="sm:col-span-2 text-slate-100">{row.value}</dd>
          </div>
        ))}
      </dl>

      <div className="pt-2">
        <h3 className="text-sm font-semibold text-white mb-2">Pitch & Surface Report</h3>
        <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
          {info.pitchReport}
        </p>
      </div>
    </div>
  );
}
