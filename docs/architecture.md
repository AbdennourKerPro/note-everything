# Note Everything — application overview and architecture

Note Everything is a private notebook for work and personal notes. Each space has its own folder tree. You can save a sentence at the root, create a formatted note in a subfolder, or move an existing note as the collection grows.

This document defines the proposed first release. The [implementation plan](implementation-plan.md) gives the build order and the checks for each milestone.

## Everyday use

| Intent | User path | Result |
|---|---|---|
| Record work as it happens | In Work, open Projects → Billing and select **New note**. Give the note a title, write what happened, and save. | The note appears in Billing's alphabetical list. Its date appears under the title. |
| Organize related notes | Create a Tests subfolder in Billing and move a test note there. | The note keeps its identity, content and date. Its folder path changes. |
| Format a note | Use the editor toolbar to add a heading, bold text, a checklist or a code block. | The editor displays the formatting as you write. A saved note opens with the same formatting on another device. |
| Pick up a commitment | On the rollout note, add “Check the next invoice batch” and give it a Friday due date. | The item appears in Work's open follow-ups. Open it to recover the rollout context. Marking it complete records the completion time. |
| Change context | Switch to Personal and record progress on a renovation. | The folder tree, note list, search and follow-ups use Personal. Returning to Work recovers any unfinished Work draft. |
| Find an earlier decision | Search Work for “invoice totals,” select December 2, or combine a keyword with a date range. | Results show matching titles, note dates, folder paths and a short excerpt. Opening a result retrieves the full note. |
| Prepare a status update | Open a week in Work and copy its review. | The review groups the week's entries by folder, lists follow-ups completed during that week, and identifies follow-ups still open today. The copied plain text is ready to edit or share. |

On desktop, the sidebar contains the space switcher, folder tree, search and trash. The center lists notes in the selected folder. The editor opens on the right. On a phone, the folder tree, note list and editor each have their own view with back navigation.

## Scope and defaults

- One owner signs in from multiple devices. Work and Personal are provisioned once. Every operation has an explicit space. A note stays in its original space throughout its life.
- A note belongs to one folder or the root of its space. Folders can contain notes and other folders. The selected folder determines where a new note goes. The note list is alphabetical by title.
- The visual editor supports headings, bold, italics, lists, checklists, links and code. Use the existing activity date as the note date. For a new note it defaults to the current date in the owner's timezone. Display and search use that same date.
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
| Folder | Space ID, optional parent folder ID, name | A null parent denotes the space root. A composite foreign key enforces that parent and child share a space. Reject moves that would place a folder inside itself or one of its descendants. |
| Note | Space ID, optional folder ID, title, structured document, plain-text body, activity date, created and updated timestamps, integer version, optional trash timestamp | A composite foreign key enforces that folder and note share a space. The plain-text body supports excerpts, search and compatibility with the first client. |
| Follow-up | Parent note ID, text, optional due date, creation timestamp, optional completion timestamp | Require nonblank text. Derive owner, space and folder through the parent. Completing sets a timestamp once. Reopening clears it. |

Index folders by space and parent, and notes by space, folder and title for navigation. Use an activity-date index for date filtering and a PostgreSQL GIN full-text index over note titles and plain-text bodies. Use the same explicit text-search configuration for indexing and querying. Store the editor's document and its text projection together. Render supported editor nodes and link types with the application renderer.

## Write behavior

- **Capture and retry.** Save a note in one transaction. If a response is lost, retry with the same UUID. An existing note in the authorized space yields its current state and the retry cannot overwrite subsequent edits. An ID collision outside the authorized space returns a generic conflict. Keep pending draft text until acknowledgement.
- **Draft isolation.** Key drafts by signed-in owner, space and capture context (root, folder or existing note). Read legacy plain-text drafts during the transition. Preserve the pending note ID for a retry. Clear local drafts on explicit sign-out.
- **Editing.** Match owner, space, ID and version when updating a note. Advance the version on each change, including trash and restore. A stale write returns a conflict. Retain the local text and let the owner inspect the latest saved version before resubmitting.
- **Note moves and trash.** Moving a note updates its folder and version. Trashing it hides the note and its follow-ups from active queries. Restore clears the trash timestamp and makes their previous state visible again. Provide a space-scoped trash listing for recovery.
- **Follow-up state.** An open follow-up has no completion timestamp. Repeating a completion preserves its original completion time. The completed section of a review reflects the current saved completion timestamp. Reopening an item removes that completion from the review.

## Read behavior

| View | Query rules |
|---|---|
| Folder navigation | List the selected folder's direct children and active notes in the selected space. At the root, include notes without a folder. Sort notes by title and ID for stable pagination. |
| Search | Search active notes in the selected space by keywords in title or body, the displayed note date, or both. Accept a single day or an inclusive range. Combined searches require both conditions. Rank keyword results by relevance with title and ID as tie-breakers. Sort date-only results by title and ID. Include the note's folder path and date in results. |
| Open follow-ups | Join to active parent notes in the selected space. Put dated items first, earliest due first, followed by undated items. Each result includes enough parent context to open its note. |
| Weekly review | Use Monday through Sunday in the owner's timezone. Group the week's active notes by folder, including notes at the root. Select completions by timestamp from local Monday midnight up to the next local Monday midnight. Label open items “Currently open,” including when reviewing a past week. |
| Export | Produce a versioned JSON snapshot of one space in a consistent read transaction. Include the folder tree, notes and follow-ups with IDs, relationships, dates, document content and lifecycle fields, including trashed notes. Omit session and authentication data. |

The review is a live reading of saved records. For example, editing an old note changes its text in that week's review. Copying a review produces a point-in-time text summary.
