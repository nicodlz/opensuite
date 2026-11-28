import * as React from "react";
import { haptic } from "../shell/esuno-app.ts";
import { phoneViews, type CalendarView } from "./model.ts";
import { viewLabel } from "./views.ts";

/** Small line icons drawn like the shared set (24 px grid, 2 px stroke). */
function ViewIcon({ view }: { view: CalendarView }) {
  const paths: Record<CalendarView, string> = {
    agenda: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
    day: "M4 5h16v15H4zM4 9h16M9 3v4M15 3v4M9 14h6",
    three: "M3 5h18v15H3zM3 9h18M9 9v11M15 9v11",
    week: "M3 5h18v15H3zM3 9h18M6 9v11M9 9v11M12 9v11M15 9v11M18 9v11",
    month: "M3 5h18v15H3zM3 10h18M3 15h18M9 5v15M15 5v15",
  };
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[view]} />
    </svg>
  );
}

/** Bottom view switcher on phones, above the system gesture area. */
export function MobileViews({
  view,
  onView,
}: {
  view: CalendarView;
  onView: (view: CalendarView) => void;
}) {
  return (
    <nav className="cal-bottom-nav" aria-label="Affichage">
      {phoneViews.map((item) => (
        <button
          key={item}
          type="button"
          aria-pressed={view === item}
          onClick={() => {
            if (item !== view) haptic("selection");
            onView(item);
          }}
        >
          <span className="cal-bottom-icon">
            <ViewIcon view={item} />
          </span>
          <span className="cal-bottom-label">{viewLabel(item)}</span>
        </button>
      ))}
    </nav>
  );
}
