# Constructor fixes

New metrics and calendars use fewer grid cells. Existing geometry stays intact. New buttons use plain surfaces. Blocks support background color, opacity and reset. Editor outlines stay out of exported HTML. Block duplication is available on the canvas and keyboard, while section copying remains in the outline. Section appearance and typography inheritance are preserved.

Calendars mark today independently of the selected date and refresh the marker every second, including at midnight.

Framework is an unmodified version 1.4.1 package built from its independent source repository. The constructor owns editor controls and defaults. Section appearance extensions live in templateInfo and are applied through framework-adapter, document-content and document-surface. They are outside the library document schema.

Upgrade the exact library version and run test:compatibility, the build, and plan-fixes, section-theme and qa-bugs browser tests. Only public entry points are imported. No package transformation scripts are used.


In version 1.4.1 calendar widgets support mode: single or range, an optional date and range: {start, end}. Missing values select today at render time (a one-day interval in range mode). Explicit dates and intervals take priority and remain selected after midnight. renderCalendar accepts undefined as its initial date.


Calendar widgets scale proportionally to the available block width and height. Resizing the block scales the calendar, labels and day cells. Standalone renderCalendar keeps its base size. Date and range selection work at every scale.
