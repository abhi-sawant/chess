---
name: release
description: Prepare a Chess Stats release (version bump, CHANGELOG section, tests, build, local web zip, backend zip when changed, checksums, release notes) for a given version.
disable-model-invocation: true
argument-hint: <version, e.g. 0.2.0>
---

Prepare the release `$ARGUMENTS` of Chess Stats. Work from the repo root (`C:\Code\Chess Stats`). The web app is the
Vite project at the root (npm), the PHP sync API is in `backend/`. There is one version for both: `"version"` in
`package.json` (and `package-lock.json`, kept in step by `npm version`), mirrored in the `VERSION` file at the root,
which is what triggers the Release workflow. Tags are
`vX.Y.Z`. This is a Windows machine: run the shell steps below with the Bash tool (Git Bash). It has `unzip` and
`sha256sum` but no `zip`, so zips are made with Windows' own `tar.exe` (bsdtar), called by its full path because
Git Bash's `tar` is GNU tar, which cannot write zips.

## 0. Validate

- `$ARGUMENTS` must be SemVer `X.Y.Z` (strip a leading `v`). If missing or malformed, ask for it and stop.
- It must be greater than the current `package.json` version, unless it already equals it (bump done by hand, or the
  very first release of the current version). If tag `vX.Y.Z` already exists (`git tag --list`), stop: that version
  is released. If `releases/vX.Y.Z/` already exists, ask before overwriting.
- Note the branch and `git status`. Releases are published from `master`.

## 1. Work out what changed

Take the latest changes in the working tree and since the last release: `git status`, `git diff` and `git log` since
the last tag (`git describe --tags --abbrev=0 --match 'v*'`; fall back to the whole history if there is none, it is
short). Read the diffs of user-visible changes (features, UI, fixes, sync behaviour, PWA/offline behaviour) across
`src/`, `public/`, `index.html` and `backend/`; ignore pure refactors, tests and docs unless they matter to users or
self-hosters. Uncommitted changes are part of this release; do not commit them.

Note whether `backend/` changed since the last tag (ignoring `backend/SETUP.md`), and in particular
`backend/database/`. A schema change needs a migration for the live database, because `schema.sql` only creates
tables from scratch: if there is none yet, write `backend/database/migrate-X.Y.Z.sql` with the `ALTER`/`CREATE`
statements that take an existing database from the last release to this one (idempotent where MySQL allows), and
call it out in the CHANGELOG. The Deploy workflow refuses to upload a backend whose `database/` changed until it is
run by hand, after the SQL has been imported.

Also note anything self-hosters must do: new `config.php` keys (compare `config.example.php`), new
`cors_origins`, new cron jobs, new `.htaccess` rules, a new `VITE_*` build variable.

## 2. Bump and document

- `npm version X.Y.Z --no-git-tag-version` (add `--allow-same-version` if it already equals). This sets
  `package.json` and `package-lock.json`, then write the same `X.Y.Z` plus a newline to `VERSION`; check all three
  changed and nothing else did.
- Add a `## X.Y.Z — <today's date, YYYY-MM-DD>` section at the top of `CHANGELOG.md`, above the previous release.
  Replace an `## Unreleased` section if one exists, folding its entries in (leave an empty `## Unreleased` heading
  above the new section). Use `### Added / Changed / Fixed` as needed, plus `### Backend` for API changes and
  required server steps (migration SQL, config keys) with a pointer to the right `backend/SETUP.md` section. Write for
  users, in the voice of README.md, short plain sentences. The heading format matters: the Release workflow finds the
  section by the second word of a `## ` line.
- If the release changes something CLAUDE.md or README.md describe, update them too (CLAUDE.md's "Keep this file
  current" rule).

## 3. Verify and build

Run, stopping on any failure and reporting it:

```bash
npm ci && npm test && npm run build
```

`npm test` takes about two minutes (the `games-data.json` import). `npm ci` reinstalls `node_modules`; if it fails
because a file is locked (a running dev server), stop the server you started, or fall back to `npm install` and say
so. Then the backend:

```bash
for f in $(git ls-files 'backend/*.php'); do php -l "$f" > /dev/null || echo "LINT FAIL $f"; done
```

Use `C:\xampp\php\php.exe` if `php` is not on PATH. If the local API answers (`curl -s http://localhost:8080/health`
shows `"db":true`), also run `php backend/tools/smoke-test.php http://localhost:8080` and report the result; if it
does not, say the smoke test was not run locally (CI runs it against MySQL in `backend-test.yml`). Do not start
MySQL or XAMPP yourself.

## 4. Assemble `releases/vX.Y.Z/` (gitignored)

A local dry run of what CI will publish, and a manual fallback.

```bash
V=X.Y.Z; R="$PWD/releases/v$V"; mkdir -p "$R"
TAR=/c/Windows/System32/tar.exe
```

- `chess-stats-web-X.Y.Z.zip`: always. The *contents* of `dist/` at the zip root, including the hidden
  `.htaccess`, without `puzzles/` (the local build copies `public/puzzles` in; the release ships without shards) and
  without any stray `*.zip`:
  `(cd dist && $TAR -a -cf "$R/chess-stats-web-$V.zip" $(ls -A | grep -vx puzzles | grep -v '\.zip$'))`.
  Confirm `index.html`, `.htaccess` and `sw.js` are at the zip root and no `puzzles/` entry exists (`unzip -l`).
- `chess-stats-backend-X.Y.Z.zip`: only if `backend/` changed since the last tag, or on a first release. The
  *contents* of `backend/` at the zip root (backend/SETUP.md section 4.6). The local `backend/` holds the real
  `config/config.php` (database password, app secret, SMTP password), `storage/mail.log` and old zips, so build the
  file list from git, which leaves out everything gitignored:
  `(cd backend && git ls-files -co --exclude-standard -- . | $TAR -a -cf "$R/chess-stats-backend-$V.zip" -T -)`.
  Then `unzip -l` it and confirm `public/index.php` is there and `config/config.php`, `storage/mail.log` and any
  `.zip` are **not**. If either secret file appears, delete the zip and stop.
- `SHA256SUMS.txt`: `(cd "$R" && sha256sum --text *.zip > SHA256SUMS.txt)` (two-space separator, bare names).
- `RELEASE_NOTES.md`: the same text CI will publish. Model it on the previous `releases/v*/RELEASE_NOTES.md` if one
  exists. Title `# Chess Stats X.Y.Z — <headline>`, then the CHANGELOG section, a database-change warning if
  `backend/database/` changed, and a Downloads table listing every artifact with a one-line "how to deploy" each
  (web zip → `backend/SETUP.md` section 7; backend zip → sections 4.6 and 10, keeping the server's `config.php`), and
  `SHA256SUMS.txt`. If there is no backend zip, say the API did not change since the last release.

## 5. Report

Summarise: old → new version, whether the backend zip is included and why, any migration or server step, the folder
contents with sizes, test results (vitest, PHP lint, smoke test run or not), and the CHANGELOG entry.

Do NOT commit, tag, push, or create a GitHub release; remind the user of the remaining steps. CI does the publishing
once the bump + CHANGELOG commit lands on `master`:

- `.github/workflows/release.yml` builds the web zip and (if `backend/` changed since the last tag, after the
  backend smoke test passes) the backend zip, tags `vX.Y.Z` and creates the GitHub Release with the CHANGELOG section
  as notes.
- `.github/workflows/deploy.yml` uploads `dist/` to the web host and `backend/` to the API folder over FTPS. If
  `backend/database/` changed, its backend job stops: import the migration SQL in phpMyAdmin first, then run Deploy by
  hand (Actions → Deploy → Run workflow → `backend`).
- Puzzle shards are never deployed by CI; upload `dist/puzzles` by hand only when they were rebuilt.

The local `releases/vX.Y.Z/` folder is a dry run and manual fallback.
