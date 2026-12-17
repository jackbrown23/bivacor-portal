# Evaluation room

A private, invitation-only workspace for a joint evaluation. React and Vite serve a generic shell. Supabase handles email codes, Postgres and private files. A Vercel Node function signs a file only after authorizing the caller. There are no production fixtures, built-in credentials, CRM sync, automated invitations or public content routes.

## First deployment

Use a dedicated, empty Supabase project and a Vercel account approved for commercial use. Confirm the region and data handling before uploading confidential files. No credentials or room data belong in Git, build logs, test snapshots or preview environments.

1. In Supabase SQL Editor run [schema.sql](schema.sql) once as postgres. Leave the Data API enabled for public and keep room_private outside the exposed schemas. Do not add general access policies to the files bucket.
2. In Authentication, enable the **Before User Created** Postgres hook using public.allow_invited_signups. Enable email signup with email confirmation and secure email changes. Disable anonymous access, phone and third-party providers. Keep the standard session_id and amr claims. The policy requires a verified email, a current session, an email code or magic-link authentication method and current membership. Password-only sessions cannot read rooms.
3. Set both **Magic Link** and **Confirm signup** email templates to include the numeric code `{{ .Token }}` instead of a link. Use a short OTP expiry, keep rate limits enabled and configure approved custom SMTP for delivery outside the Supabase team. Use the final HTTPS origin for Site URL. No wildcard redirects are needed.
4. To create a room and its first owner, replace the example address with the authorized owner's lowercase address and run privately in SQL Editor. Repeat only for a separate room.

```sql
with new_room as (
  insert into public.rooms (title) values ('Evaluation') returning id
)
insert into public.members (room_id, email, role)
select id, 'owner@example.invalid', 'owner' from new_room returning room_id;
```

5. Import the reviewed source in Vercel. Use the Vite preset, project root, `bun install --frozen-lockfile`, `bun run build` and output `dist`. Keep the root api directory for the Node function. Set production variables from Project Settings in Supabase. Use the project URL (https://PROJECT.supabase.co) for VITE_SUPABASE_URL and its publishable key for VITE_SUPABASE_PUBLISHABLE_KEY. Put the secret key in SUPABASE_SECRET_KEY **only** on the server. Never add a VITE_ prefix to the secret. Leave previews unconfigured or use a completely isolated test project. Build again after environment changes.
6. Verify on the deployed origin before inviting anyone. Confirm unauthenticated visitors see only sign-in. Test owner email delivery, a private PDF upload, sharing, a signed PDF view and download, an approved test viewer in another browser, revoked access, and a denied request for another room. Confirm the API returns 401 without a session and old file URLs expire. Check Loom playback with a permitted test clip. Use no prospect accounts for these checks.

## Operating the room

- Sign in with an authorized email. In Room settings change the room title and welcome. Grant **Viewer** access to named emails. **Contributor** also permits marking shared tasks complete or open. Revoke then re-add to change roles. Granting access does not send anything. Only a database administrator can add owners.
- Add materials, tasks, requirements and meetings. Save privately or select **Visible to buyers** to share with all members. Edits to shared items are immediately visible when saved as shared. Moving to drafts hides the item. Archive removes it from the active list and preserves the record. Preview as buyer filters the owner's view for review. Actual buyer restrictions run at the database.
- Group materials by topic, including Assurance and References. Upload trusted files up to 50 MiB or paste HTTPS links. PDFs can open in the browser. Office files and videos download. Use a Loom share URL for inline playback. External hosts enforce their own access, including for previously shared links. Verify access separately. There is no malware scanning or offline copy protection.
- Use dated tasks with milestones, owners and next steps for the action plan. Capture original questions and approved answers separately from evidence status. Link materials to questions or meetings. Hidden materials are omitted from buyer lists. Share only cleared content.
- Revocation blocks subsequent authorized reads. A page refreshes on focus and every minute. Already delivered copies cannot be recalled. Signed links are bearer links valid for 60 seconds. Uploads use new random paths. Replaced files, archived files and interrupted uploads may leave private objects behind. Review retention with the storage administrator.

## Local verification

Use Bun 1.4 or compatible and PostgreSQL 15+ tools on PATH. The database test runs as a non-root user and creates its own temporary socket-only cluster.

```sh
bun install --frozen-lockfile
bun run build
bun test
./test-db.sh
# Set CHROMIUM to a compatible Chromium executable or install Playwright Chromium.
bun walkthrough.mjs
```

The walkthrough starts a loopback Vite server and intercepts requests with fictional fixtures. Set CAPTURES to a directory outside the repository to save screenshots. PostgreSQL tests simulate Supabase's base tables, roles and JWT context. The signing tests stub network requests. These checks do not prove hosted email delivery, provider configuration, video playback or live storage.

For interactive development use a separate sandbox, copy .env.example to .env.local and configure the two public variables. Run `bun run dev` for the frontend. File links need the Vercel function as well. Use a private test deployment with separate server secrets for end-to-end testing.
