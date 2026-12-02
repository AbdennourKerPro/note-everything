# Note Everything — application overview and architecture

Note Everything is a private work log. Its basic unit is a note about something you did or want to remember. Saving a sentence should be enough to build a useful history. Projects give that history context, and follow-ups let you act on a commitment without losing the note that explains it.

This document defines the proposed first release. The [implementation plan](implementation-plan.md) gives the build order and the checks for each milestone.

## Everyday use

| Intent | User path | Result |
|---|---|---|
| Record work as it happens | In Work, write “Finance confirmed the corrected invoice totals” and save. | The note appears in today's Work history. Text is the only required input. Its first nonempty line serves as its label. |
| Keep a project history | Assign that note to Billing. Later, open Billing and record the rollout there. | A note started in Billing inherits the project. Both notes appear in Billing and on their respective activity dates. Editing either view edits the same record. |
| Pick up a commitment | On the rollout note, add “Check the next invoice batch” and give it a Friday due date. | The item appears in Work's open follow-ups. Open it to recover the rollout context. Marking it complete records the completion time. |
| Change context | Switch to Personal and record progress on a renovation. | Capture, project choices, search, reviews and follow-ups now use Personal. Returning to Work recovers any unfinished Work draft. |
| Find an earlier decision | Search Work for “invoice totals” and narrow by project or activity dates. | Results show matching notes, their dates, project names and a short excerpt. Opening a result retrieves the full note. |
| Prepare a status update | Open a week in Work and copy its review. | The review groups entries by day and project, lists follow-ups completed during that week, and identifies follow-ups still open today. The copied plain text is ready to edit or share. |

You can record Tuesday's work on Friday by setting the activity date to Tuesday. You can also save a note before deciding which project it belongs to. Both cases feed the same history immediately.

## Scope and defaults

- One owner signs in from multiple devices. Work and Personal are provisioned once. Every operation has an explicit space. A note stays in its original space throughout its life.
- Notes are plain text. A note can belong to one project and produce any number of follow-ups. Project assignment, due dates and follow-ups are optional.
- PostgreSQL holds saved data. A browser draft survives an accidental reload on that device. The first release requires a connection to confirm a save.
- The release includes search, weekly review, per-space export, backup and restoration. Shared editing, attachments, recurring reminders and offline synchronization are deferred.

## Deployment architecture and cost

Use GitHub Pages for the application files, Supabase Free for sign-in and saved notes, and the existing NAS for an encrypted recovery copy. The app works away from home even when the NAS is offline. The target is zero recurring service fees within the published free allowances. The NAS uses existing storage, electricity and internet access.

| Component | Technology and responsibility |
|---|---|
| Web client | Next.js and TypeScript with static export. GitHub Pages serves the generated HTML, CSS and JavaScript over HTTPS on its included `github.io` address. Load private data in the browser after sign-in. [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports) |
| Hosting and releases | GitHub Free supports Pages from a public publishing repository. The existing source repository can stay private by publishing only the generated files to a separate public repository. Use a standard Linux GitHub Actions runner for public-repository builds, or build locally for the separate publishing repository. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |
| Identity | Supabase Auth with GitHub OAuth. GitHub handles sign-in on its own domain. Supabase exchanges the callback and issues a session. Only the administratively enrolled owner's Supabase user UUID can access application data. [GitHub sign-in with Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-github) |
| Data and business rules | One Supabase Free project runs PostgreSQL and the HTTPS Data API. The browser uses the Supabase JavaScript client with a publishable key and the signed-in user's token. SQL functions perform transactional writes, search, weekly review and export. [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api) |
| Recovery | A scheduled job on the NAS pulls a logical database backup over an outbound encrypted connection. If its OS cannot run the backup tools, run the job on an existing computer and write the encrypted file to the NAS share. [Supabase backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) |

### Request path and access control

Opening the Pages URL downloads the same public application files for everyone. Saving a note sends its body, space ID, stable note UUID and session token over HTTPS directly to Supabase. The Data API validates the token. A database function resolves the owner from `auth.uid()`, checks the space, and commits the write before acknowledging it. Reading from another device uses the same identity and database. Note contents never pass through the Pages build.

Keep application tables in a schema outside the exposed Data API schemas. Expose a small API schema of SQL functions. Grant execution only to the authenticated role for the intended functions and revoke default public execution. Use invoker functions with narrowly scoped underlying grants and row-level security (RLS) on all application tables. Policies bind access to the enrolled owner and owned spaces, including follow-ups through their parent notes. The owner enrollment record is writable only by an administrator. A second GitHub user who authenticates has no application access. [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)

Only the project URL and publishable key belong in the static build configuration. Keep the GitHub OAuth secret in Supabase, migration credentials on the administrator's machine and backup credentials on the backup host. A Pages project shares its browser origin with other Pages projects under the same hostname. Use an owner-controlled Pages hostname where all published scripts are trusted, or a dedicated free GitHub organization hostname for isolation.

### Free-tier operating limits

Supabase Free currently includes a 500 MB database per project and 5 GB of egress. Projects can pause after a week of inactivity. Budget for index growth and backup transfers as well as note text. If a paused backend prevents a save, preserve the draft, resume the project in Supabase and retry using the same note ID. Review usage before reaching the limits. If continued growth exceeds the allowance, evaluate moving the backend to the NAS against its actual memory, storage and remote-access capabilities before any migration. [Supabase pricing](https://supabase.com/pricing)

Pages currently limits a published site to 1 GB and has a soft bandwidth limit of 100 GB per month. Its bandwidth covers the static client. Database traffic counts against Supabase. Use the included domain, standard runners and free project tier throughout. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## Persistent model

Use UUID primary keys, foreign keys for relationships, date-only columns for calendar dates and timezone-aware timestamps for events. The server assigns write timestamps.

| Entity | Fields beyond its primary key | Integrity and lifecycle |
|---|---|---|
| User | Stable authentication identity, IANA timezone | Unique authentication identity. Confirm the owner's timezone at setup. |
| Space | Owner ID, kind (`work` or `personal`) | Unique per owner and kind. Provision both in one transaction on first sign-in. |
| Project | Space ID, name, optional archive timestamp | Require a nonblank name. Archived projects retain their notes and history. |
| Note | Space ID, optional project ID, body, activity date, created and updated timestamps, integer version, optional trash timestamp | Require nonblank text. A composite foreign key from (space ID, project ID) to the project's unique (space ID, ID) pair enforces same-space assignment. |
| Follow-up | Parent note ID, text, optional due date, creation timestamp, optional completion timestamp | Require nonblank text. Derive owner, space and project through the parent. Completing sets a timestamp once. Reopening clears it. |

Start with indexes on space ownership, notes by space and activity date, notes by project and activity date, follow-ups by parent, and a PostgreSQL GIN full-text index on note bodies. Use a single explicit text-search configuration for indexing and querying. Check query plans with a representative history before adding indexes.

## Write behavior

- **Capture and retry.** Save a note in one transaction. If a response is lost, retry with the same UUID. An existing note in the authorized space yields its current state and the retry cannot overwrite subsequent edits. An ID collision outside the authorized space returns a generic conflict. Keep pending draft text until acknowledgement.
- **Draft isolation.** Key drafts by signed-in owner, space and capture context (general capture, project or existing note). Preserve the pending note ID for a retry. Switching spaces cannot move a draft. Clear local drafts on explicit sign-out.
- **Editing.** Match owner, space, ID and version when updating a note. Advance the version on each change, including trash and restore. A stale write returns a conflict. Retain the local text and let the owner inspect the latest saved version before resubmitting.
- **Archiving and trash.** An archived project remains searchable and its existing notes remain editable. Reject new assignments to it. Trashing a note hides it and its follow-ups from active queries. Restore clears the trash timestamp and makes their previous state visible again. Provide a space-scoped trash listing for recovery.
- **Follow-up state.** An open follow-up has no completion timestamp. Repeating a completion preserves its original completion time. The completed section of a review reflects the current saved completion timestamp. Reopening an item removes that completion from the review.

## Read behavior

| View | Query rules |
|---|---|
| Day and project history | Filter active notes by space and selected date or project. Order by activity date descending, creation time descending, then ID for stable pagination. Editing the body keeps its place in history. |
| Search | Search active note bodies in the selected space, optionally filtered by project and inclusive activity-date range. Rank by text relevance, then use history order to break ties. Archived projects remain available as history filters. |
| Open follow-ups | Join to active parent notes in the selected space. Put dated items first, earliest due first, followed by undated items. Each result includes enough parent context to open its note. |
| Weekly review | Use Monday through Sunday in the owner's timezone. Group active notes by activity date and project, including an unassigned group. Select completions by timestamp from local Monday midnight up to the next local Monday midnight. Label open items “Currently open,” including when reviewing a past week. |
| Export | Produce a versioned JSON snapshot of one space in a consistent read transaction. Include projects, notes and follow-ups with IDs, relationships, dates and lifecycle fields, including archived projects and trashed notes. Omit session and authentication data. |

The review is a live reading of saved records. For example, editing an old note changes its text in that week's review. Copying a review produces a point-in-time text summary.
