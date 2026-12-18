# Architecture decisions

Layers: routes (`src/app`) → feature hooks → repositories → SQLite. Domain logic is pure TypeScript.

- **Offline-first:** SQLite is the only data store. No feature depends on a network.
- **Academic history is never destroyed:** courses are archived, not deleted. Foreign keys use
  `ON DELETE RESTRICT` for academic records, and grade entries keep a snapshot of the course name and credits.
  A course can be permanently deleted only when nothing references it.
- **Migrations** are versioned, run in a transaction and never edited after release.
- **Build order:** foundation, navigation and design system, database, then screens.

## Database schema

The initial SQLite migration creates `semesters`, `courses`, `assignments`, `classes`, `exams`,
and `grade_entries`. Courses may optionally reference a semester; assignments, classes, exams,
and grade entries reference their course with `ON DELETE RESTRICT`. Grade entries also retain the
course name and credits recorded with the grade, plus an optional semester reference. Courses use
`archived_at` for archival instead of deletion. A course can have one grade entry per semester;
SQLite's `user_version` tracks applied migrations. Migration 3 adds a constrained `priority` field
to assignments, defaulting existing and new records to `medium`. Migration 4 adds a nullable
`ends_at` field to exams so existing exam records remain valid. Migration 5 adds nullable assessment
score, maximum-score, and date fields to grade entries, preserving older letter-grade snapshots.
It replaces the former one-grade-per-course/semester indexes with a case-insensitive
course/title/date duplicate constraint so a course can have multiple assessment records.

Class sessions represent recurring weekly meetings using a weekday and local start/end times.
Optional start and end dates bound the recurrence. The schedule UI reads and writes sessions only
through `ClassScheduleRepository`; archived courses are excluded from the active weekly timetable.

Exams use local date/time input persisted as ISO timestamps. `ExamRepository` owns exam queries and
CRUD, including date filtering and conflict checks against exams and recurring class sessions.

Grade assessments use `GradeRepository` for CRUD and course snapshots. `grade-calculations.ts`
weights assessment percentages by maximum score, applies the centralized configurable percentage
bands, then weights course GPA points by the captured course credits. Legacy letter-grade rows are
retained and may contribute their stored GPA points when those points fit the displayed 4.0 scale,
but no assessment percentage is inferred. The default scale is A (90-100, 4.0), B (80-<90, 3.0),
C (70-<80, 2.0), D (60-<70, 1.0), and F (<60, 0.0); GPA values are estimates, not official
institutional calculations.

Attendance records are stored in the version 6 `attendance_records` table. Each record references
an existing course with `ON DELETE RESTRICT`, preserving attendance history when a course is
archived and preventing a referenced course from being deleted. Attendance status is constrained
to `PRESENT`, `ABSENT`, `LATE`, or `EXCUSED`. Two partial unique indexes prevent duplicate
sessions: timed records are unique by course, date, and start time; records without a start time are
unique by course and date. The migration adds a new table and indexes only; it does not rewrite
existing tables or records. Attendance percentages are calculated in `attendance.ts`; `EXCUSED`
records are excluded from the denominator, while `LATE` records count as attended. The default
warning and critical thresholds are 75% and 60%, respectively, and are not institutional policy.

Notification preferences, scheduled notification identifiers, and received notification history
are stored in the version 7 tables. Migration 7 adds these tables without modifying existing
academic records. Local notifications are synchronized from persisted exams, recurring classes,
and pending assignments; stable keys combine event identity, occurrence, and reminder interval.
The app's default global notification setting is disabled until the student enables it and grants
device permission. Scheduled class instances are generated for a rolling 30-day horizon and
reconciled whenever the app launches or academic records change.

Migration 8 adds the single-row `app_settings` table for persistent appearance selection and the
last locally generated backup timestamp. It does not rewrite academic tables. Settings are read and
written through `AppSettingsRepository`; the shared theme hook resolves the selected system, light,
or dark palette.

Local backups use a versioned JSON format carrying the database schema version. Export and restore
are implemented in `BackupRepository`; restore validates the format and table columns, then replaces
the backed-up academic records, notification preferences/history, and appearance within one SQLite
transaction. Foreign keys and table constraints validate record relationships; a failed restore
rolls back without replacing existing data. The versioned backup includes semesters, courses,
assignments, classes, exams, grades, attendance, notification preferences/history, and appearance.
The `scheduled_notifications` table is intentionally excluded because its identifiers refer to
native notifications on one installation; existing mappings are retained until the notification
service cancels and rebuilds them after restore. Backup JSON is not encrypted. A full local-data
reset clears academic records and notification history, restores notification defaults, resets the
appearance preference to `system`, and clears the local backup timestamp. Backup files are limited
to 25 MB for safe on-device JSON parsing and transfer.

## Academic analytics

Analytics are calculated on demand from the existing repositories; no derived values are persisted
and no schema migration is required. GPA and score-weighted averages reuse the grade domain
calculations and captured course-credit snapshots. Semester filters use the saved semester link for
grade entries and the semester's date range for assignments, exams, and attendance records.
Historical trends only use dates or semester periods stored with those records.

Assignments do not have a recorded-result relationship to grade entries, exams store scheduling
details but no result, courses have active/archived state but no completion field, and attendance
contains recorded sessions rather than a complete cancelled-class-aware timetable. Analytics must
not infer assignment or exam scores, completed courses, completed exams, or total scheduled classes
from titles, archive state, or dates. The UI labels these unavailable measures and reports past
exams as past scheduled exams.
