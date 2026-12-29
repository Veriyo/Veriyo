# RevenueGuard MVP — Veriyo infrastructure

Standalone application served from `/revenueguard/`. The existing Veriyo homepage and quote flow are unchanged.

## Features
- Supabase Auth sign-in (password or email OTP depending on existing project settings)
- Private per-user prospect pipeline
- Website tracking, Google PageSpeed Insights mobile scans, and findings
- Repair task creation and status tracking

## Backend
- Uses the existing Supabase project `xxigkehuqtwaihyxaahk`.
- Tables `public.revenueguard_sites`, `revenueguard_scans`, `revenueguard_tasks`, and `revenueguard_prospects`.
- Row-level security limits each signed-in user to their own records.
- Edge Function: `revenueguard-scan` with JWT verification enabled.
- Public/anonymous access to RevenueGuard tables is explicitly revoked.
- Only the publishable key is included in client-side code; no secret or service role key is published.
- Existing Veriyo tables, functions and front-end files are not modified.

## Deployment
The folder is static: configure the existing host to publish this repository root and serve `/revenueguard/index.html`. When Cloudflare Pages auto-deploys the `main` branch from the repository root, merging this feature makes `/revenueguard/` available. If the host has a different output directory or deployment branch, update its build configuration accordingly. Cloudflare itself was not linked to this ChatGPT session for direct deployment verification.

For Supabase email OTP links, add the eventual `https://<existing-veriyo-domain>/revenueguard/` URL to the project's Auth redirect URL allowlist, if needed.

## Honest scope
The scanner performs a public Google Lighthouse mobile performance assessment. It does not test checkout payments, run user session recordings, detect actual lost revenue, or perform fully automated ongoing monitoring. Add scheduled scanning only after rate limits, permissions, and customer demand have been validated.

## Testing checklist
1. Confirm old `/` and `/quote.html` pages are unchanged.
2. Visit `/revenueguard/`, sign in.
3. Add one publicly accessible website.
4. Run a scan and inspect PageSpeed findings.
5. Create a repair task from a finding and update its status.
6. Add a prospect and change its pipeline stage.
7. Sign out and confirm private records are inaccessible.
