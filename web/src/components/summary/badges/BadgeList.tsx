import type { Recap } from "@/lib/contracts";
import { BadgeIcon } from "../badgeIcons";
import { BADGE_RULE_TEXT } from "./rules";

export type EarnedBadge = Recap["badges"][number] & { rule?: string };

/** Solo las insignias ganadas (las que trae el recap), cada una con la regla que la otorgó. */
export function BadgeList({ badges }: { badges: EarnedBadge[] }) {
  return (
    <section data-testid="summary-badges">
      <h2 className="num mb-4 text-title font-extrabold uppercase">Lo que ganaste</h2>
      {badges.length === 0 ? (
        <p className="max-w-[44ch] text-body text-text-2">Sin insignias esta vez. La próxima sesión cuenta.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {badges.map((b) => {
            const rule = b.rule ?? BADGE_RULE_TEXT[b.id];
            return (
              <li key={b.id} className="flex items-center gap-4 py-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-line-strong text-text">
                  <BadgeIcon slug={b.emoji_free_icon} size={24} />
                </span>
                <div className="min-w-0">
                  <p className="num text-lead font-extrabold uppercase">{b.label}</p>
                  {rule && <p data-testid="badge-rule" className="text-body text-text-2">{rule}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
