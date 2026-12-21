---
"@barnacle/core": minor
---

Add user feedback through Langfuse's scores API: `POST /api/public/scores` (a batch or one score), `GET /api/public/v3/scores`, and `DELETE /api/public/scores/{id}`. A score is on a trace, an observation, or a session. `deleteTracesBefore` also deletes the scores of the deleted traces.

Run the migration again (or regenerate the Drizzle schema) to create the new `barnacle_scores` table.
