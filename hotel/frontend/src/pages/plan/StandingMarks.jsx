import { STANDING_MARKS, standingMarks } from './planTheme.js';

/**
 * Oda planı barındaki küçük işaretler (paket A). Metni barın adında yazdığı için süsleme sayılır.
 * @param {{ standing?: { vipLevel: number | null, isProblem: boolean, isLoyal: boolean } | null, limit?: number }} props
 */
export function StandingMarks({ standing, limit }) {
  const marks = standingMarks(standing).slice(0, limit);
  if (marks.length === 0) return null;
  return (
    <span aria-hidden="true" className="flex shrink-0 gap-0.5">
      {marks.map((mark) => (
        <span key={mark} className={`grid size-4 place-items-center rounded-full text-[0.6rem] font-black leading-none ring-1 ring-white/80 ${STANDING_MARKS[mark].mark}`}>
          {STANDING_MARKS[mark].symbol}
        </span>
      ))}
    </span>
  );
}
