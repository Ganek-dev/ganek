"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";

import { applications, type AccessEntry } from "@/lib/api";
import { relativeTime } from "@/lib/time";

/** Who looked at this candidate (read-access audit trail), admins only:
 * the endpoint answers 403 for members and the card simply stays hidden. */

const ACTION_LABELS: Record<string, string> = {
  view: "opened the profile",
  cv_download: "opened the CV",
  quiz_answers: "viewed the quiz answers",
  dsar_export: "exported the data bundle",
};

function actorName(entry: AccessEntry): string {
  if (entry.api_key_name) return `API key ${entry.api_key_name}`;
  return entry.actor_label || entry.actor_email || "A former teammate";
}

export function AccessTrailCard({ applicationId, now }: { applicationId: string; now: Date }) {
  const [rows, setRows] = useState<AccessEntry[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    applications
      .accessLog(applicationId)
      .then((list) => {
        if (!cancelled) setRows(list);
      })
      .catch(() => {
        if (!cancelled) setRows([]); // members get 403; decoration never breaks the panel
      });
    return () => {
      cancelled = true;
    };
  }, [applicationId]);

  if (rows === null || rows.length === 0) return null;

  // one block per person (or API key), in the order they last looked
  const groups: Array<{ name: string; rows: AccessEntry[] }> = [];
  for (const row of rows) {
    const name = actorName(row);
    const group = groups.find((g) => g.name === name);
    if (group) group.rows.push(row);
    else groups.push({ name, rows: [row] });
  }

  return (
    // closed by default: an audit trail, not something every review needs
    <details className="group mt-5 scroll-mt-4 border-t border-divider pt-5">
      <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="h-3.5 w-3.5 text-g500 transition-transform group-open:rotate-90"
        />
        <h3 className="text-[13px] font-semibold">Access</h3>
        <span className="font-mono text-[11px] text-g500">
          {groups.length} {groups.length === 1 ? "person" : "people"} · last{" "}
          {relativeTime(rows[0].created_at, now)}
        </span>
      </summary>
      <p className="mt-2 text-[12px] text-g500">
        Who looked at this candidate. Repeats within ten minutes count once.
      </p>
      <ul className="mt-2.5 space-y-2.5">
        {groups.map((group) => (
          <li key={group.name} className="text-[13px]">
            <p className="font-medium text-g700">{group.name}</p>
            <ul className="mt-0.5 space-y-0.5">
              {group.rows.map((row) => (
                <li key={row.id} className="flex items-baseline gap-2 text-g600">
                  <span>{ACTION_LABELS[row.action] ?? row.action}</span>
                  <span className="ml-auto shrink-0 font-mono text-[11px] text-g500">
                    {relativeTime(row.created_at, now)}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </details>
  );
}
