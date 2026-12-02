# Note Everything — implementation plan

Milestones 1 and 2 describe the original deployed daily log. Milestone 3 turns it into a notebook with folders, a visual editor and search. Verify the full release against the [application architecture](architecture.md).

Each milestone delivers an end-to-end capability through the app's normal entry points. Run database integration checks against PostgreSQL so ownership constraints, concurrent updates, date boundaries and search behave as they will in production.

## 1. Establish private spaces

**Outcome.** The owner can sign in from two devices and access the same Work and Personal spaces.

1. Initialize Next.js and TypeScript with static export. Set the Pages base path to the publishing repository name for a project site. Use a generated static entry page and query parameters for space, note and week so bookmarked URLs reload on Pages. Keep local development and tests on the Supabase CLI's local stack with a container runtime.
2. Create one hosted Supabase project on Free. Track SQL migrations in Git. Apply them locally first and promote tested migrations using administrator credentials outside the Pages build. Keep production credentials and real notes out of fixtures and build artifacts. [Supabase pricing](https://supabase.com/pricing)
3. Configure GitHub OAuth in Supabase. Register the Supabase Auth callback with GitHub and allowlist the exact Pages return URL in Supabase. Use the authorization-code flow with PKCE. After the owner's first login, verify their GitHub identity and enroll their Supabase UUID administratively. Keep access closed until enrollment is complete. [Supabase GitHub sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-github)
4. Migrate users and spaces in the internal schema, enable RLS, and expose only the required SQL functions through the API schema. On the enrolled owner's first setup, save the timezone and provision both spaces transactionally. Apply the same grants and ownership policies with every later migration.
5. Publish the static export to GitHub Pages. If the source is private, build locally and publish the output to a separate public Pages repository. For a public source, build and deploy the export with a standard GitHub Actions runner. Inspect the artifact for private data and privileged credentials before publication. [Pages availability](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

**Acceptance.** Sign in from the deployed URL on two devices and refresh a bookmarked view. With the public key alone, verify the API denies access. Repeat as a second authenticated identity and verify that neither reads, writes nor self-enrollment succeed. Concurrent setup creates exactly two spaces for the owner. Work and Personal stay independent in two open tabs.

## 2. Deliver a usable daily log

**Outcome.** The owner can capture, recover and correct a day's notes before any project setup.

1. Add the original notes migration with plain-text bodies and activity dates. Implement create, get, update, list by day, trash, list trash and restore operations.
2. Resolve the default activity date in the owner's timezone. Accept an explicit calendar date for backdated entries. Implement stable history ordering and pagination.
3. Connect plain-text capture to creation and the day history. Persist a scoped local draft and its pending UUID before submission. Clear the acknowledged draft only if it still matches the submitted text. Keep later typing intact.
4. Implement retry-safe creation and version-checked updates. On a stale edit, retain the draft and retrieve the current saved text. Use the same version check for trash and restore.

5. Before entering real work notes, run the backup and isolated restore described in milestone 6 against the daily-log schema.

**Acceptance.** Interrupt a save after the database commits and retry it. Exactly one note exists. Reload an unfinished draft, switch spaces and return to it. Backdate a note, edit it and verify its activity date. From two devices, submit competing edits and verify the second cannot silently replace the first. Trash and restore a note through the app.

## 3. Build the folder notebook, visual editor and search

**Outcome.** The owner can browse notes by folder, format them, and find them by date, keywords or both.

1. Add a migration for nested folders, note titles and structured documents. Keep existing notes at each space's root with their IDs, body text, dates, version and trash state. Derive initial titles from the first nonempty line and render legacy bodies as plain-text paragraphs. Preserve compatibility with the deployed daily-log API while rolling out the new client. Apply and verify the database migration before deploying the Pages build.
2. Add space-scoped operations for creating, renaming and moving folders, browsing the tree and moving notes. Enforce same-space references, check folder moves for cycles, and serialize conflicting tree moves. Use the existing note version check for moves. Create a note directly in the currently selected folder.
3. Implement the desktop sidebar, alphabetical note list and editor pane. Give mobile separate folder, note list and editor views. Use folder and note IDs in bookmarkable routes. Display the note date under its title.
4. Add the visual editor toolbar for headings, bold, italics, lists, checklists, links and code. Save the structured document and its text projection together. Recover drafts in the editor and retain unsaved content during version conflicts.
5. Add full-text search over titles and note bodies, plus a calendar date or an inclusive date range. Allow date-only and keyword-only searches. When combined, require both to match. Return each result's title, date, path and excerpt. Keep keyword results ranked by relevance and date-only results alphabetical.

**Acceptance.** Upgrade a populated daily-log database and verify old notes are visible at the root with their dates and contents. Create a folder with two levels of descendants, move a note into a subfolder, format it and reopen it from another device. Verify that cross-space moves and folder cycles fail. Search for a word by itself, a date by itself, and a word with an inclusive date range. Confirm that boundary dates match, unrelated notes stay out of combined results, and date-only results are alphabetical. Open a search result and check that its path leads to the correct folder.

## 4. Track follow-ups

**Outcome.** The owner can collect open commitments across folders and revisit the note behind each one.

1. Add the follow-ups migration and parent index. Implement add, edit text or due date, complete and reopen operations. Resolve write access through the active parent note and its space.
2. Expose a note's follow-ups and a space-wide open list with parent links, ordered by due date with undated items last. Make completion and reopening safe to repeat.
3. Apply the same active-parent predicate to open lists and subsequent reporting queries. Preserve child rows when a parent is trashed.

**Acceptance.** Create two actions on one note, one with a due date. Complete it twice and verify a single unchanged completion timestamp. Reopen it. Trash and restore its parent and verify both actions reappear in their previous state.

## 5. Generate a weekly review

**Outcome.** The owner can turn a selected week's entries into a status update without rewriting their history.

1. Implement a space-scoped PostgreSQL function for the weekly review. Select notes by activity date, completed follow-ups by completion instant, and currently open follow-ups by present state.
2. Compute both Monday boundaries in the owner's timezone before converting them to instants. Group entries by folder and include notes at the root.
3. Render the review and generate copyable plain text from the same result. Include the space, week dates and clearly labeled sections so the text makes sense outside the app.

**Acceptance.** Use a week spanning a daylight-saving transition. Include a backdated note, an unassigned note, an action opened last week and completed this week, and an action completed exactly at the next Monday boundary. Verify the last completion belongs to the following week. Compare copied text with the displayed review and verify both use only the selected space.

## 6. Verify portability and recovery

**Outcome.** The owner can take a readable copy of either space and recover the service after loss of its database.

1. Implement the versioned per-space JSON export in the architecture. Verify folder relationships, formatted content, trash state and completion fields against a populated fixture. Verify that every exported follow-up resolves to a note in the same file.
2. Schedule a nightly logical backup from the NAS, or from an existing computer with access to its share. Use the Supabase CLI backup procedure for roles, schema and data, including the Auth records needed to preserve owner IDs. Use the session pooler if the backup host needs IPv4. Encrypt with an age recipient key before retaining the archive. Keep the recovery key separately, retain seven successful daily copies, record the last successful run and retain the prior copy on failure. [Supabase CLI backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
3. Restore a backup into an isolated local Supabase stack. Reconfigure OAuth and redirect settings for the recovery environment, then sign in and verify the restored owner's access, grants and RLS policies. Record the steps and elapsed restore time. Repeat the milestone 2 drill with the full release schema.
4. Apply all migrations to a fresh database and upgrade a database populated at milestone 2. Exercise sign-in, cross-device capture, search, follow-ups, weekly review and export on the upgraded version.

**Release check.** Save one Work note and one Personal note from different devices. Search for each, create and complete a follow-up, and copy a weekly review. Export Work and verify Personal content is absent. On the restored service, compare folder paths, formatted documents, note dates and follow-up state with the backup fixture.

## Operating within the free tiers

Before release, check the Supabase usage dashboard for database size and egress, including a representative backup. Multiply the measured backup transfer by the number of scheduled runs per month. If full daily dumps would consume the available egress, reduce their frequency, document the longer recovery window and recheck usage. Verify draft recovery during a backend outage and document how to resume a paused project. Keep the deployment on the free plans. Visual design remains a separate phase. [Supabase pricing](https://supabase.com/pricing)
