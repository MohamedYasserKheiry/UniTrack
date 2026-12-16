# Architecture decisions

Layers: routes (`src/app`) → feature hooks → repositories → SQLite. Domain logic is pure TypeScript.

- **Offline-first:** SQLite is the only data store. No feature depends on a network.
- **Academic history is never destroyed:** courses are archived, not deleted. Foreign keys use
  `ON DELETE RESTRICT` for academic records, and grade entries keep a snapshot of the course name and credits.
  A course can be permanently deleted only when nothing references it.
- **Migrations** are versioned, run in a transaction and never edited after release.
- **Build order:** foundation, navigation and design system, database, then screens.
