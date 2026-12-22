---
"@barnacle/react": patch
---

Give the portal's list pages (traces, sessions, users, scores) one shared design:

- The column labels are engraved on the panel above the screen. On the traces list a label sorts the list, and you can drag the edge of a column to resize it. The widths are kept in the browser.
- Each row has a lamp at its left: red for an error, amber for a warning.
- Rows are two lines high. The time column shows the clock time, with the full date in its tooltip.
- The count of results is the last item on the filter row, with the export key next to it. The Level keys are gone: type `level:ERROR` in the search.
- The LED meters in the list columns are gone.
- The pager and the empty state use the same blue LCDs as the rest of the page. An empty list shows its message on the screen itself.
