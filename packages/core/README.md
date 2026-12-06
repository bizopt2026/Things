# @todo/core

Pure TypeScript rules shared by the web app and the server: model, lists (Inbox…Logbook), Today/Upcoming views,
Korean/English quick-entry parsing, recurrence, time blocks and Outlook busy rules.

- Date-only values are `"YYYY-MM-DD"` floating local dates.
- Timed values are `Temporal.ZonedDateTime` strings: absolute instant + the zone they were entered in.
- Every function takes `now`/`zone` explicitly; nothing reads the clock.
