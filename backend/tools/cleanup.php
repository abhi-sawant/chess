<?php
declare(strict_types=1);

// Deletes expired sign-in codes, expired sessions, old rate-limit counters and the data of reviews and annotations
// deleted 30 days ago, and warns when the disk fills up.
// Run daily from cPanel > Cron Jobs, e.g.:
//   /usr/local/bin/php /home/USER/api.chess.slowatcoding.com/tools/cleanup.php >/dev/null 2>&1

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/src/bootstrap.php';

$codes = Db::run('DELETE FROM login_codes WHERE expires_at < ?', [now_utc()])->rowCount();
$sessions = Db::run('DELETE FROM sessions WHERE expires_at < ?', [now_utc()])->rowCount();
$limits = Db::run('DELETE FROM rate_limits WHERE window_start < ?', [time() - 86400])->rowCount();
$deleted = Sync::clearDeleted();

$used = Storage::check();

echo gmdate('c') . " cleanup: $codes codes, $sessions sessions, $limits rate-limit rows, $deleted deleted items cleared, " . round($used / 1048576) . " MB stored\n";
