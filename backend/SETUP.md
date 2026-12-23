# Chess Stats sync backend: setup guide

This guide takes you from nothing to a working sync server at **https://api.chess.slowatcoding.com** on MilesWeb shared
hosting. It also covers running the same server on your Windows PC with XAMPP for development. It assumes no backend
experience: every step says where to click and what to type.

Contents

1. [How it works](#1-how-it-works)
2. [What is in this folder](#2-what-is-in-this-folder)
3. [Local setup with XAMPP](#3-local-setup-with-xampp)
4. [MilesWeb setup](#4-milesweb-setup)
5. [Email (sign-in codes)](#5-email-sign-in-codes)
6. [Daily cleanup job (cron)](#6-daily-cleanup-job-cron)
7. [Deploying the frontend app](#7-deploying-the-frontend-app)
8. [Checking that everything works](#8-checking-that-everything-works)
9. [Troubleshooting](#9-troubleshooting)
10. [Maintenance](#10-maintenance)
11. [API reference](#11-api-reference)

---

## 1. How it works

The app stays **offline-first**. Without an account nothing changes: everything lives in the browser and the app never
talks to this server. The server is only a backup and sync point for people who sign in.

```
 Browser A (chess.slowatcoding.com)               api.chess.slowatcoding.com              MySQL
 ┌──────────────────────────────┐   HTTPS + JSON   ┌──────────────────────────┐   ┌──────────────────┐
 │ IndexedDB (games, reviews…)  │ ───────────────▶ │ PHP: public/index.php    │──▶│ users, sessions  │
 │ Stockfish (runs here only)   │ ◀─────────────── │ stores opaque blobs      │   │ items (your data)│
 └──────────────────────────────┘                  └──────────────────────────┘   └──────────────────┘
 Browser B signs in with the same email ─▶ pulls everything ─▶ same library
```

- **Signing in.** The user types an email address. The server emails a 6-digit code (valid 10 minutes). The user types
  the code and gets a sign-in token, which the browser keeps. No passwords exist, so there is nothing to reset or leak.
  Accounts are created automatically on the first sign-in.
- **What syncs.** Games, engine reviews, board annotations (variations, comments, arrows), stars and lessons, your usernames, puzzle
  progress (rating, attempts, Storm/Streak/Rush runs, puzzles on repeat, puzzle sets), practised opening lines, the repertoire, saved analyses, and the review method, board and puzzle
  preferences. Each item is compressed by the browser and stored as-is. The server never reads or changes your games,
  but the data is not end-to-end encrypted: whoever runs the server could read it, and the app says so. In Settings a
  browser can leave out everything but games and usernames.
- **What does not.** Engine analysis is never done on the server. What depends on the device (theme, engine and depth) and
  the Chess.com and Lichess import state stay per browser, and so do the switches and the token for lichess.
- **When it syncs.** Automatically: a few seconds after changes, when the app opens or you come back to its tab, every
  5 minutes while the tab is visible, and when the connection comes back. There is also a **Sync now** button in Settings.
- **Deletes sync too.** Deleting games in one browser deletes them from the cloud copy and from other signed-in
  browsers. **Signing out** keeps everything in that browser.
- **Deleted reviews and annotations** can be restored for 30 days (Settings → **Recently deleted**). The item is marked as
  deleted for every browser, but its data stays in the `items` row until the daily cleanup job (chapter 6) clears it. It
  counts towards the account's quota and gives way when new data needs the space. Deleting the cloud copy or the account
  removes it at once.
- **Conflicts.** If the same thing changed in two browsers between syncs: the newer review wins (newer analysis
  format first), the newer annotation, practice card, repertoire move or saved analysis wins, usernames from both are merged, and the puzzle rating with more puzzles
  behind it wins.

## 2. What is in this folder

```
backend/
  public/            ← the ONLY folder the web server should expose (document root)
    index.php          every request comes here and is routed to src/
    .htaccess          URL rewriting, HTTPS redirect, Authorization header fix
  src/               the PHP code (not reachable from the web)
    bootstrap.php      loads config.php and the classes
    Http.php           CORS, JSON in/out, reading the token
    Db.php             MySQL connection (PDO, prepared statements)
    Auth.php           email codes, sign-in, sessions, email change
    Mailer.php         sends email (built-in SMTP client, or a log file for local work)
    RateLimit.php      limits how often codes can be requested or guessed
    Sync.php           push / pull / usage / wipe of synced items, restoring deleted ones
    Storage.php        the space of all accounts together: stops uploads when it is full, warns the owner
    Account.php        "me" and delete account
    ApiError.php       error type returned as JSON
  config/
    config.example.php template; copy to config.php and fill in (config.php is never committed)
  database/schema.sql  creates the tables; import once
  tools/
    smoke-test.php     tests every endpoint against a running server (local)
    limits-test.php    tests the limits with small numbers (local)
    cleanup.php        deletes expired codes/sessions and old deleted data, warns when the space runs out; run daily by cron
  storage/             mail.log in local development (must be writable)
  .htaccess            blocks web access if the document root is set wrongly
```

Requirements: **PHP 8.1 or newer** with the `pdo_mysql` and `openssl` extensions, and **MySQL 5.7+ or MariaDB 10.3+**.
No Composer, no Node, no command line needed on the server.

---

## 3. Local setup with XAMPP

Use this to develop and test on your PC. Your XAMPP is at `C:\xampp` and has PHP 8.3, which is fine.

### 3.1 Start MySQL

1. Open the **XAMPP Control Panel** (Start menu → XAMPP Control Panel).
2. Click **Start** next to **MySQL**. The label turns green and shows port 3306.
   (You do not need to start Apache: the API uses PHP's built-in server locally.)

### 3.2 Create the database and a database user

1. In the Control Panel click **Admin** next to MySQL (or open http://localhost/phpmyadmin; for that one Apache must
   be running). phpMyAdmin opens.
2. Click the **SQL** tab and paste this, replacing `choose-a-password` with any password you like:

   ```sql
   CREATE DATABASE chess_stats CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'chess_stats'@'localhost' IDENTIFIED BY 'choose-a-password';
   CREATE USER 'chess_stats'@'127.0.0.1' IDENTIFIED BY 'choose-a-password';
   GRANT ALL PRIVILEGES ON chess_stats.* TO 'chess_stats'@'localhost';
   GRANT ALL PRIVILEGES ON chess_stats.* TO 'chess_stats'@'127.0.0.1';
   FLUSH PRIVILEGES;
   ```
3. Click **Go**.
4. In the left column click the new **chess_stats** database, then the **Import** tab → **Choose File** →
   select `backend\database\schema.sql` from this project → **Import** at the bottom.
   You should now see 5 tables: `items`, `login_codes`, `rate_limits`, `sessions`, `users`.

> Already done on this PC: during development the database `chess_stats`, its user and `backend/config/config.php`
> were created for you, and the tables imported. You can skip to 3.4 unless you start from scratch.

### 3.3 Create `config.php`

1. Copy `backend\config\config.example.php` to `backend\config\config.php`.
2. Generate a secret. In PowerShell:

   ```powershell
   C:\xampp\php\php.exe -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
   ```
   Paste the 64-character result into `'app_secret' => '...'`.
3. Set the database values:
   ```php
   'db' => ['host' => '127.0.0.1', 'port' => 3306, 'name' => 'chess_stats', 'user' => 'chess_stats', 'pass' => 'choose-a-password'],
   ```
4. Leave `'env' => 'development'` and `'mail' => ['driver' => 'log', ...]`. With the `log` driver no email is sent:
   each sign-in code is written to `backend\storage\mail.log`.

### 3.4 Run the API

From the project folder (`C:\Code\Chess Stats`) in PowerShell:

```powershell
C:\xampp\php\php.exe -S localhost:8080 -t backend/public backend/public/index.php
```

Leave the window open (Ctrl+C stops it). Open http://localhost:8080/health in a browser. You should see:

```json
{"ok":true,"service":"chess-stats-sync","time":"…","db":true}
```

In Claude Code's desktop app the same server is the `chess-stats-api` entry in `.claude/launch.json`.

### 3.5 Run the automated test

In a second PowerShell window, from the project folder:

```powershell
C:\xampp\php\php.exe backend\tools\smoke-test.php http://localhost:8080
```

It signs up a throwaway account, exercises every endpoint and deletes the account. It ends with
`All 55 checks passed.` (It reads codes from `mail.log`, so it only works with the `log` mail driver.)

The limits (guesses, codes, uploads, storage) have a test of their own, which needs only the database:

```powershell
C:\xampp\php\php.exe backend\tools\limits-test.php
```

The code-request limit is 5 per email and 20 per IP address per hour (and 10 per email per day). If you run the test many times in an hour and
get `rate_limited`, clear the counters in phpMyAdmin with `DELETE FROM rate_limits;`.

### 3.6 Use it from the app

1. The file `.env.development` in the project root already says `VITE_API_BASE=http://localhost:8080`.
2. Run `npm run dev` and open http://localhost:5173.
3. Go to **Settings → Account and sync**, enter any email (it does not need to exist locally), click
   **Email me a code**.
4. Open `backend\storage\mail.log`; the last entry has the code. Type it in and click **Sign in**.

The first sync uploads your whole library. The cloud icon at the foot of the sidebar shows the sync state.

---

## 4. MilesWeb setup

MilesWeb shared hosting uses **cPanel**. Log in to the MilesWeb client area, open your hosting service and click
**Login to cPanel** (or go to `https://slowatcoding.com:2083`). Menu names below are cPanel's; the search box at the
top of cPanel finds any of them.

Throughout, `CPUSER` means your cPanel username (shown in the right sidebar of cPanel under *General Information*).

### 4.1 Choose the PHP version

1. cPanel → **Select PHP Version** (CloudLinux) or **MultiPHP Manager**.
2. Choose **8.3** (8.1 or newer works).
   - In *MultiPHP Manager*, tick the domain `api.chess.slowatcoding.com` after you create it in 4.2 and apply 8.3.
   - In *Select PHP Version*, set the version, then on the **Extensions** tab make sure **pdo_mysql**, **mysqlnd**
     (or `nd_pdo_mysql`), **openssl**, **mbstring** and **json** are ticked.
3. Optional, under **Options** (Select PHP Version) or **MultiPHP INI Editor**: `post_max_size` and
   `upload_max_filesize` at least **16M**, `memory_limit` at least **128M**, `max_execution_time` 60.

### 4.2 Create the subdomain

1. cPanel → **Domains** (newer cPanel) → **Create A New Domain**, or **Subdomains** (older cPanel).
2. Domain / Subdomain: `api.chess.slowatcoding.com` (in the old screen: subdomain `api.chess`, domain
   `slowatcoding.com`).
3. **Untick** "Share document root" if shown.
4. **Document Root**: `api.chess.slowatcoding.com/public`
   This is important: the web server must expose only the `public` folder. The full path becomes
   `/home/CPUSER/api.chess.slowatcoding.com/public`.
5. Click **Submit** / **Create**.

If DNS for `slowatcoding.com` is managed by MilesWeb (nameservers point to MilesWeb), the subdomain's DNS record is
created automatically. If your DNS is elsewhere (e.g. Cloudflare), add an **A record** `api.chess` pointing to your
hosting server's IP (cPanel sidebar → *Shared IP Address*).

### 4.3 Turn on HTTPS

1. cPanel → **SSL/TLS Status**.
2. Find `api.chess.slowatcoding.com` (and `www.api.chess…` if listed), tick it, click **Run AutoSSL**.
3. After a few minutes it shows a green padlock. MilesWeb also offers free Let's Encrypt via **Let's Encrypt SSL** in
   some plans; either is fine.

The app is served over HTTPS, so the API must be too (browsers block HTTP calls from HTTPS pages). `public/.htaccess`
redirects HTTP to HTTPS automatically.

### 4.4 Create the MySQL database

1. cPanel → **MySQL Database Wizard**.
2. Step 1, database name: `chess_stats` → **Next Step**. cPanel prefixes it: the real name is `CPUSER_chess_stats`.
   Write it down.
3. Step 2, user name: `chess` and a strong password (use the **Password Generator** and copy it somewhere safe) →
   **Create User**. The real user name is `CPUSER_chess`.
4. Step 3: tick **ALL PRIVILEGES** → **Next Step**.

### 4.5 Create the tables

1. cPanel → **phpMyAdmin**.
2. Left column: click `CPUSER_chess_stats`.
3. **Import** tab → **Choose File** → `backend/database/schema.sql` → **Import**.
4. You should see the 5 tables `items`, `login_codes`, `rate_limits`, `sessions`, `users`.

### 4.6 Upload the code

1. On your PC, make a zip of the **contents** of the `backend` folder, **without** `config/config.php` and
   **without** `storage/mail.log`. In PowerShell from the project folder:

   ```powershell
   Compress-Archive -Path backend\public, backend\src, backend\database, backend\tools, backend\config\config.example.php, backend\.htaccess -DestinationPath $env:USERPROFILE\Desktop\chess-api.zip -Force
   ```
   Note: `Compress-Archive` puts `config.example.php` at the top of the zip; that is fine, see step 5.
   Hidden files: Windows may hide `.htaccess` in Explorer, but `Compress-Archive` includes it.
2. cPanel → **File Manager**. Click **Settings** (top right) → tick **Show Hidden Files (dotfiles)** → Save.
3. Open the folder `api.chess.slowatcoding.com` (in your home directory). It contains an empty `public` folder that
   cPanel created; you may also see a default `cgi-bin`, which can stay.
4. **Upload** → choose `chess-api.zip` → wait for 100% → go back → select the zip → **Extract** → extract into
   `/home/CPUSER/api.chess.slowatcoding.com`. Then delete the zip.
5. Make it look like this (create the `config` and `storage` folders with **+ Folder** if missing, and move
   `config.example.php` into `config`):

   ```
   /home/CPUSER/api.chess.slowatcoding.com/
     .htaccess
     public/      index.php, .htaccess
     src/         *.php
     config/      config.example.php
     database/    schema.sql
     tools/       cleanup.php, smoke-test.php
     storage/     (empty)
   ```
6. Permissions (File Manager → select → **Permissions**): folders **755**, files **644**. `storage` **755** is
   enough on cPanel because PHP runs as your user.

### 4.7 Create `config.php` on the server

1. In File Manager open `config`, select `config.example.php` → **Copy** → name it `config.php`.
2. Select `config.php` → **Edit**. Change:

   ```php
   'env' => 'production',
   'app_secret' => '…64 random characters…',   // generate a NEW one, do not reuse the local one
   'db' => [
       'host' => 'localhost',
       'port' => 3306,
       'name' => 'CPUSER_chess_stats',
       'user' => 'CPUSER_chess',
       'pass' => 'the database password from 4.4',
   ],
   'cors_origins' => [
       'https://chess.slowatcoding.com',
   ],
   ```
   To generate the secret on your PC: `C:\xampp\php\php.exe -r "echo bin2hex(random_bytes(32)), PHP_EOL;"`.
   You can keep `http://localhost:5173` in `cors_origins` if you want to test your local app against the live API.
   Two more values are worth setting: `limits.site_bytes`, the space all accounts may use together (10 GB unless you
   set it; keep it below what your plan leaves for MySQL), and `alert_email`, your own address, which gets an email when
   80% of it is used.
3. Leave the `mail` section for the next chapter, and **Save Changes**.
4. Set `config.php` permissions to **600** (owner read/write only) for extra safety.

Open https://api.chess.slowatcoding.com/health. You should see `{"ok":true,…,"db":true}`.
Then open https://api.chess.slowatcoding.com/config/config.php: it must answer with a JSON `not_found` error (the
request is handled by index.php because `config/` is outside the document root), never show your file.

---

## 5. Email (sign-in codes)

Sign-in only works once the server can send email. Use a mailbox on your own domain through SMTP, which is far more
reliable than PHP's `mail()`.

### 5.1 Create the sending mailbox

1. cPanel → **Email Accounts** → **+ Create**.
2. Domain `slowatcoding.com`, username `noreply`, a strong password (save it), storage 50 MB is plenty → **Create**.

### 5.2 Find the SMTP settings

1. In **Email Accounts**, next to `noreply@slowatcoding.com` click **Connect Devices**.
2. Under **Secure SSL/TLS Settings (Recommended)** note the **Outgoing Server** (usually `mail.slowatcoding.com`) and
   the **SMTP Port** (usually **465**).

### 5.3 Put them in `config.php`

```php
'mail' => [
    'driver' => 'smtp',
    'from_email' => 'noreply@slowatcoding.com',
    'from_name' => 'Chess Stats',
    'smtp' => [
        'host' => 'mail.slowatcoding.com',
        'port' => 465,
        'secure' => 'ssl',
        'username' => 'noreply@slowatcoding.com',
        'password' => 'the mailbox password',
        'verify_peer' => true,
        'timeout' => 15,
    ],
],
```

If sending fails with a certificate error, the mail server's certificate is issued for the server's hostname rather
than `mail.slowatcoding.com`. Either use that hostname as `host` (shown in Connect Devices as the server name, e.g.
`something.mysecurecloudhost.com`) or set `'verify_peer' => false`.
If port 465 is blocked, use `'port' => 587, 'secure' => 'tls'`.

### 5.4 Make sure emails reach the inbox (SPF, DKIM, DMARC)

Without these, Gmail and Outlook often put the codes in spam.

1. cPanel → **Email Deliverability**. Find `slowatcoding.com`.
2. If it says **Problems Exist**, click **Repair** for SPF and for DKIM, and confirm. If your DNS is managed outside
   MilesWeb, copy the suggested SPF and DKIM TXT records into your DNS provider instead.
3. Add a DMARC record (cPanel → **Zone Editor** → `slowatcoding.com` → **+ Add Record** → TXT):
   - Name: `_dmarc.slowatcoding.com.`
   - Record: `v=DMARC1; p=none; rua=mailto:you@your-real-address.com`
4. Wait up to an hour for DNS, then test: request a sign-in code for your own Gmail address from the app.
   In Gmail, open the message → ⋮ → **Show original**: SPF, DKIM and DMARC should all say **PASS**.

Tips: send from `noreply@` but keep the mailbox alive (do not delete it); do not change the subject format; the
built-in rate limits (5 codes per email, 20 per IP per hour, 10 per email per day) keep you from being flagged for bulk mail.

---

## 6. Daily cleanup job (cron)

Expired codes and sessions are harmless but pile up. A daily job removes them. It also clears the data of reviews and
annotations deleted more than 30 days ago, which the app promises, so do set it up.

1. cPanel → **Cron Jobs**.
2. *Add New Cron Job*: Common Settings → **Once Per Day (0 0 \* \* \*)**.
3. Command:

   ```
   /usr/local/bin/php /home/CPUSER/api.chess.slowatcoding.com/tools/cleanup.php >/dev/null 2>&1
   ```
   If that path does not work, try `/usr/local/bin/ea-php83` or `/opt/cpanel/ea-php83/root/usr/bin/php` (cPanel's
   *Cron Jobs* page or MilesWeb support can confirm the PHP binary path).
4. **Add New Cron Job**. To see output once, temporarily remove `>/dev/null 2>&1` and set "Cron Email" at the top of
   the page; you will get an email like `cleanup: 3 codes, 0 sessions, 12 rate-limit rows, 4 deleted items cleared, 57 MB stored`.

---

## 7. Deploying the frontend app

The app itself is a static site. It needs to know the API address at build time.

1. `.env.production` in the project root already contains:
   ```
   VITE_API_BASE=https://api.chess.slowatcoding.com
   ```
2. Build on your PC: `npm run build`. The site is in `dist/`.
3. Create the app's domain in cPanel like in 4.2: `chess.slowatcoding.com` with document root
   `chess.slowatcoding.com` (no `public` here), and run AutoSSL for it (4.3).
4. Zip the **contents** of `dist/` and upload/extract them into `/home/CPUSER/chess.slowatcoding.com/`
   (replace old files when updating).
5. `dist/.htaccess` is included automatically (it comes from `public/.htaccess` in the project). It sends the
   `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` headers the multi-thread engine needs, the right type
   for `.wasm` files, an HTTPS redirect, and tells browsers not to cache `index.html` so new builds show up. It also
   serves `index.html` for app paths such as `/games`, so links and page refreshes work, and keeps `sw.js` and
   `manifest.webmanifest` uncached so installed copies of the app pick up new versions. Without it, opening any page
   other than `/` directly gives a 404.
   It also sends the security headers: HTTPS only (HSTS), no framing by other sites, and a **Content-Security-Policy in
   report-only mode**, which blocks nothing. To see whether it would, open the app, use it for a while (a review, an
   import, the explorer, a sync) and look for "Content Security Policy" in the browser's console (F12). After a release
   or two without any, the policy can be enforced: the comment in the file says how. If you serve the API or the puzzles
   from another address, change `connect-src` there.
6. Puzzles: run `npm run puzzles` before `npm run build` to include them (about 310 MB download and some 360 MB in
   `dist/puzzles`). Check your hosting plan's disk and file-count limits (inodes) first.

The API allows calls only from origins in `cors_origins`, so the app must be served from exactly
`https://chess.slowatcoding.com` (or add other origins to the list).

### 7.1 Automatic deployment from GitHub

After the first manual setup above (domains, SSL, database, `config.php`), GitHub Actions can upload every change for
you. `.github/workflows/deploy.yml` runs on each push to `master`: app changes are tested, built and uploaded to the
app's folder; backend changes are smoke-tested against MySQL and uploaded to the API folder. Only changed files are
sent. It never touches the puzzle shards, `config/config.php` or `storage/`.

1. cPanel → **FTP Accounts** → create **two** accounts, each locked to one folder, so that neither password opens the
   other site or anything else on the hosting plan:
   - `deploy-web`, **Directory** `/home/CPUSER/chess.slowatcoding.com`
   - `deploy-api`, **Directory** `/home/CPUSER/api.chess.slowatcoding.com`

   (Replace the suggested `public_html/…`.) Note the server name (cPanel → FTP Accounts → **Configure FTP Client**,
   usually `ftp.slowatcoding.com` or the server hostname).
2. GitHub → the repository → **Settings → Secrets and variables → Actions → New repository secret**, seven times:
   - `FTP_SERVER`: the FTP server name
   - `FTP_WEB_USERNAME`: the full FTP user, e.g. `deploy-web@slowatcoding.com`, and `FTP_WEB_PASSWORD`
   - `FTP_API_USERNAME`: e.g. `deploy-api@slowatcoding.com`, and `FTP_API_PASSWORD`
   - `FTP_WEB_DIR`: `/` (an account sees its own folder as the root)
   - `FTP_API_DIR`: `/` (that folder is the one that contains `public/`, not `public/` itself)
3. GitHub → **Actions → Deploy → Run workflow** (target `both`) for the first upload. It takes a few minutes the
   first time (the Full engine is about 94 MB); later runs send only what changed.

**Moving from one shared account.** The workflow still accepts the older secrets `FTP_USERNAME` and `FTP_PASSWORD` for
both sites, with the full folders in `FTP_WEB_DIR` and `FTP_API_DIR`. To split them: create the two accounts above, add
the four new secrets, set both `_DIR` secrets to `/`, run **Deploy** by hand once (target `both`), check both sites, then
delete the old FTP account in cPanel and the secrets `FTP_USERNAME` and `FTP_PASSWORD`. Do the secrets in one go: a deploy
in between would upload to the wrong folder.

The actions in the workflows are pinned to commits (`uses: owner/action@<commit> # version`), so that a tag that is moved
cannot bring other code to your passwords. To update one, look up the commit of its new release
(`git ls-remote https://github.com/owner/action refs/tags/v1.2.3^{} refs/tags/v1.2.3`) and change both.

If a push changes `backend/database/`, the backend upload stops on purpose: import that release's
`database/migrate-X.Y.Z.sql` in phpMyAdmin (4.5), then run **Deploy** by hand with target
`both`. When a push changes the app and the API, the app is uploaded only after the API upload succeeded, so a new app
never meets an older API; a stopped or failed API upload holds the app back too.

Releases: pushing a new `VERSION` (matching `package.json`, with a `CHANGELOG.md` section) to `master` also publishes a GitHub
Release with the web zip and, when the API changed, a backend zip, for manual deployment.

---

## 8. Checking that everything works

From PowerShell on your PC (Windows 10+ has `curl.exe`):

```powershell
curl.exe -s https://api.chess.slowatcoding.com/health
```
→ `{"ok":true,"service":"chess-stats-sync",…,"db":true}`

```powershell
curl.exe -s -X POST https://api.chess.slowatcoding.com/auth/request-code -H "Content-Type: application/json" -d '{\"email\":\"you@gmail.com\"}'
```
→ `{"ok":true}` and an email arrives within a minute.

```powershell
curl.exe -s -X POST https://api.chess.slowatcoding.com/auth/verify -H "Content-Type: application/json" -d '{\"email\":\"you@gmail.com\",\"code\":\"123456\"}'
```
(use the real code) → `{"token":"…","user":{…}}`

```powershell
curl.exe -s https://api.chess.slowatcoding.com/me -H "Authorization: Bearer PASTE_TOKEN"
```
→ your email and usage. If this says *Sign in first* although you passed the token, see "Authorization header" below.

Then the real test: open https://chess.slowatcoding.com → **Settings → Account and sync** → sign in → wait for
"Last synced just now". Open the app in another browser (or a private window), sign in with the same email, and your
games appear.

Do **not** run `tools/smoke-test.php` against the live server: it needs the `log` mail driver.

---

## 9. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `/health` shows a cPanel "Index of" page or 404 | Document root is wrong. It must be `…/api.chess.slowatcoding.com/public` (4.2). cPanel → Domains → Manage → change Document Root. |
| `/health` gives **403 Forbidden** | Either the document root points at the `backend` folder itself (the root `.htaccess` blocks it; fix as above), or `public/.htaccess` is an old copy without the `Require all granted` block, so the root `.htaccess` deny is inherited by `public/`. Re-upload `public/.htaccess`. Also check permissions (4.6, step 6). |
| `{"error":"not_configured", … config.php is missing}` | `config/config.php` not created or in the wrong folder (4.7). |
| `{"error":"db_unavailable"}` | Wrong DB name/user/password, or the user lacks privileges. Remember the `CPUSER_` prefix. Temporarily set `'env' => 'development'` to see the exact MySQL error, then set it back. |
| **500** with no JSON | A PHP error before the app starts, usually an old PHP version. Check cPanel → **Errors** or the `error_log` file in `public/`, and the PHP version (4.1). |
| App: refreshing a page like `/games` gives the host's **404** | `dist/.htaccess` is missing (hidden file not uploaded) or `mod_rewrite` is off. Re-upload it. |
| Browser console: *blocked by CORS policy* | The page's origin is not in `cors_origins` (exact match: `https://`, no trailing slash, no `www` unless you serve `www`). |
| Browser console: *ERR_BLOCKED_BY_RESPONSE.NotSameOriginAfterDefaultedToSameOriginByCoep* | An old copy of `Http.php` without the `Cross-Origin-Resource-Policy` header. Re-upload `src/`. |
| `/me` says *Sign in first* even with a token | The host strips the `Authorization` header. `public/.htaccess` normally fixes this; make sure it was uploaded (hidden files!). If it still fails, ask MilesWeb support to enable passing the Authorization header to PHP (`CGIPassAuth On`). |
| Sign-in: *The email could not be sent* | SMTP settings (5.3). Set `'env' => 'development'` briefly: the error then shows the SMTP server's reply, e.g. `535 Incorrect authentication data` (wrong password) or a certificate error (see 5.3). |
| Codes arrive in spam | SPF/DKIM/DMARC (5.4). |
| *Too many attempts. Try again in about N minutes.* | The rate limit. Wait, or `DELETE FROM rate_limits;` in phpMyAdmin. Limits are in `config.php` → `limits`. |
| *Your cloud storage is full* | The per-account quota (`limits.quota_bytes`, 1000 MB by default; users are not shown it). Raise it if your hosting disk allows. |
| *This account has uploaded too much today* | `limits.upload_mb_per_day` (1500 MB unless set), which stops a runaway device or a misused account. It resets at midnight UTC. |
| *The sync server is out of space* | All accounts together reached `limits.site_bytes` (10 GB unless set). See "Watching usage" in chapter 10, then remove what does not belong there or raise the limit. MySQL gives freed space back only after `OPTIMIZE TABLE items;`, and its figure can be a day old. |
| Settings: *Not accepted by the server: 1 review* | That item is larger than `limits.max_item_bytes` or `max_request_bytes`, or the server is older than the app. Everything else is synced; the item is tried again when it changes or the app is reloaded. |
| *Request is too large* / 413 from Apache | PHP `post_max_size` is below 16M (4.1). The app sends at most about 2 MB per request, so 8M is the practical minimum. |
| Sync seems stuck "Uploading…" on a huge first sync | Normal for thousands of reviews: each request carries about 1.5 MB. Leave the tab open; it resumes where it stopped if interrupted. |

Where are error details? PHP writes uncaught errors to the PHP error log: cPanel → **Metrics → Errors**, or a file
named `error_log` next to `index.php`. The API never sends stack traces to browsers in production.

---

## 10. Maintenance

- **Backups.** cPanel → **Backup** → *Download a MySQL Database Backup* → `CPUSER_chess_stats`. MilesWeb also takes
  automatic backups (check your plan). Users' browsers keep their own copies too.
- **Updating the code.** With automatic deployment (7.1) this happens on every push to `master`. By hand: upload the
  changed files from `backend/src` and `backend/public` (or a release's backend zip) over the old ones. Never
  overwrite `config/config.php`. A change that needs database changes comes with `database/migrate-X.Y.Z.sql`;
  import it in phpMyAdmin before uploading the new code.
- **Rotating the secret.** Change `app_secret` in `config.php`. Only codes waiting to be typed in stop working;
  existing sign-ins stay valid.
- **If a secret got out.** `config/config.php`, a copy of it or an archive with it in (such as an old
  `backend/backend.zip` made by hand, which git ignores) holds the database and mailbox passwords and the app secret. If
  such a file was ever shared or uploaded: change the database password (cPanel → MySQL Databases) and the mailbox
  password, put both and a new `app_secret` into `config.php` on the server, sign everyone out as below, and delete the
  file. Delete archives you no longer need in any case; make new ones as in 4.6, without `config.php` and `mail.log`.
- **Signing everyone out.** phpMyAdmin → `sessions` → **Empty** (TRUNCATE).
- **Deleting a user by hand.** phpMyAdmin → SQL: `DELETE FROM users WHERE email = 'person@example.com';`
  (their items and sessions are removed with them). Users can also do it themselves in Settings.
- **Watching usage.** `SELECT u.email, COUNT(*) items, ROUND(SUM(i.size)/1048576,1) mb FROM items i JOIN users u ON
  u.id = i.user_id GROUP BY u.id ORDER BY mb DESC;` The size of everything is in the cleanup job's output (chapter 6).
  At 80% of `limits.site_bytes` the server writes a line to the error log and an email to `alert_email`, once a day.
- **Disk.** Compressed reviews are roughly 20–60 KB each, games about 1 KB. 1,000 reviewed games ≈ 50 MB.

---

## 11. API reference

All responses are JSON. Errors look like `{"error":"code","message":"Human readable text"}` with a 4xx/5xx status.
Authenticated endpoints need `Authorization: Bearer <token>`.

| Method and path | Auth | Body / query | Response |
|---|---|---|---|
| `GET /health` | no | | `{ok, service, time, db}` |
| `POST /auth/request-code` | no | `{email}` | `{ok:true}` (always, so it does not reveal who has an account) |
| `POST /auth/verify` | no | `{email, code}` | `{token, user:{id,email}}` |
| `POST /auth/logout` | yes | | `{ok:true}` |
| `GET /me` | yes | | `{user:{id,email,createdAt}, usage:{kinds, bytes}, deleted:{kind: n}, sessions}` (item counts and stored size, used to size a new device's first download; the quota is not exposed. `deleted`: what can be restored. `sessions`: signed-in browsers) |
| `GET /sync/pull` | yes | `?since=<cursor>&epoch=<epoch>&limit=<1..1000>` | `{items:[{kind,key,stamp,deleted,data}], cursor, more, epoch, head, reset}` |
| `POST /sync/push` | yes | `{epoch, items:[{kind,key,stamp,deleted,data}]}` | `{cursor, epoch}`; `409 epoch_changed` if the cloud copy was wiped meanwhile |
| `GET /sync/deleted` | yes | `?after=<cursor>&limit=<1..5000>` | `{items:[{kind,key,deletedAt}], cursor, more}`: deleted reviews and annotations that can be restored |
| `POST /sync/restore` | yes | `{items:[{kind,key}]}` | `{restored}`: how many are live again; the next pull has them |
| `DELETE /sync/data` | yes | | `{ok:true}`: deletes the cloud copy, starts a new epoch and ends every sign-in of the account, this one included |
| `POST /account/request-email-code` | yes | `{email}` | `{ok:true}`: sends a code to the new address |
| `POST /account/email` | yes | `{email, code}` | `{user:{id,email}}`: changes the email and tells the old address; `409 email_taken` if another account has it |
| `GET /account/sessions` | yes | | `{sessions:[{id,createdAt,lastUsedAt,current}]}`; `lastUsedAt` is written at most once an hour |
| `POST /account/sessions/end` | yes | `{id}` or `{others:true}` | `{ended}`: signs out one other browser, or all of them |
| `DELETE /account` | yes | | `{ok:true}`: deletes the account, its data and sessions |

- `kind` is one of `game`, `review`, `annotation`, `gameMark`, `setting`, `puzzleAttempt`, `puzzleRun`, `puzzleCard`, `puzzleSet`, `openingDrill`, `repertoire`, `analysis`, `pref`. `key` identifies the item
  within its kind (≤190 chars). `stamp` is the app's change marker (≤64 chars). `data` is base64 of gzip-compressed
  JSON, `null` when `deleted` is true.
- A pull with another `epoch` than the account's (a new device sends 0) starts over, and its first page has the account's
  `setting` items in front, so that the usernames come with the first games. They come again in their place.
- A delete of an item the server does not know is ignored.
- `429 rate_limited`: too many codes, guesses or uploads. `507 site_full`: no space left for new data.
- Every stored change gets the next number in the user's sequence. `cursor` is the last number the client has seen;
  `pull` returns items with a higher number in order, in pages (`more: true` means ask again).
- `epoch` changes when the cloud copy is wiped. A client sending an old epoch gets `reset: true` and starts over.
- Limits (`config.php` → `limits`): 8 MB per request, 2 MB per item, 1000 items per push, 1000 MB per account.
