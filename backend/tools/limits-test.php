<?php
declare(strict_types=1);

// Tests the limits (guesses, codes, uploads, storage) with small numbers, by calling the classes in src/ directly.
// Uses the database of config/config.php, so local only ('env' => 'development').
//
//   C:\xampp\php\php.exe backend\tools\limits-test.php

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$config = require dirname(__DIR__) . '/config/config.php';
if (($config['env'] ?? '') !== 'development') { fwrite(STDERR, "Not on a live server.\n"); exit(2); }
$config['mail']['driver'] = 'log';
$config['alert_email'] = '';
$config['limits'] = array_merge($config['limits'], [
    'codes_per_ip_per_hour' => 1000,
    'verifies_per_ip_per_hour' => 1000,
    'codes_per_email_per_hour' => 4,
    'codes_per_email_per_day' => 3,
    'verifies_per_email_per_hour' => 6,
    'code_attempts' => 2,
    'upload_mb_per_day' => 3,
    'quota_bytes' => 700 * 1024,
    'site_bytes' => 0,
]);
$file = tempnam(sys_get_temp_dir(), 'chess');
$use = static function (array $limits) use (&$config, $file): void {
    $config['limits'] = array_merge($config['limits'], $limits);
    file_put_contents($file, '<?php return ' . var_export($config, true) . ';');
};
$use([]);
// cfg() reads its file once, so the case of a full site runs in a second process
$full = ($argv[1] ?? '') === 'full';
if ($full) $use(['site_bytes' => 1]);
putenv("CHESS_STATS_CONFIG=$file");
register_shutdown_function(static fn () => @unlink($file));
$_SERVER['REMOTE_ADDR'] = 'limits-test-' . bin2hex(random_bytes(4)); // its own counters
ini_set('error_log', PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null');
require dirname(__DIR__) . '/src/bootstrap.php';

set_error_handler(static fn (int $n, string $m, string $f, int $l) => throw new ErrorException($m, 0, $n, $f, $l));

$failures = 0;
function check(string $label, bool $ok, mixed $detail = null): void
{
    global $failures;
    echo ($ok ? '  ok   ' : '  FAIL ') . $label . ($ok ? '' : "\n         " . json_encode($detail)) . "\n";
    if (!$ok) $failures++;
}
/** The error code $fn fails with, or 'ok'. */
function outcome(callable $fn): string
{
    try { $fn(); return 'ok'; } catch (ApiError $e) { return $e->errorCode; }
}
function push(array $user, string $key, int $bytes, bool $deleted = false, string $kind = 'game'): string
{
    $item = ['kind' => $kind, 'key' => $key, 'stamp' => '1', 'deleted' => $deleted];
    if (!$deleted) $item['data'] = base64_encode(random_bytes($bytes));
    return outcome(static fn () => Sync::push($user, ['epoch' => 1, 'items' => [$item]]));
}

$email = 'limits-' . bin2hex(random_bytes(4)) . '@example.test';
Db::run('INSERT INTO users (email, created_at) VALUES (?, ?)', [$email, now_utc()]);
$user = Db::one('SELECT id, email FROM users WHERE email = ?', [$email]);
$user['id'] = (int) $user['id'];
try {
    if ($full) {
        check('A full site takes no new data', push($user, 'a', 10) === 'site_full');
        check('but still takes deletes', push($user, 'a', 0, true) === 'ok');
    } else {
        $ask = static fn () => outcome(static fn () => Auth::requestCode(['email' => $email]));
        $guess = static fn () => outcome(static fn () => Auth::verify(['email' => $email, 'code' => 'none']));
        check('Three codes a day per email', [$ask(), $ask(), $ask(), $ask()] === ['ok', 'ok', 'ok', 'rate_limited']);
        check('Wrong guesses count against every live code', [$guess(), $guess(), $guess()] === ['invalid_code', 'code_expired', 'code_expired']);
        $guess(); $guess(); $guess();
        check('Guesses per email and hour', $guess() === 'rate_limited');

        check('An upload within the limits', push($user, 'a', 600 * 1024) === 'ok');
        check('The quota of the account', push($user, 'b', 200 * 1024) === 'quota_exceeded');
        check('An item that shrinks is taken', push($user, 'a', 1024) === 'ok');

        $kept = static fn () => Sync::deletedCounts($user['id'])['review'] ?? 0;
        push($user, 'r', 400 * 1024, false, 'review');
        check('A deleted review is kept', push($user, 'r', 0, true, 'review') === 'ok' && $kept() === 1);
        check('It stays when a push is refused', push($user, 'b', 750 * 1024) === 'quota_exceeded' && $kept() === 1);
        check('and gives way to new data that needs the space', push($user, 'b', 500 * 1024) === 'ok' && $kept() === 0);
        push($user, 'b', 0, true);

        push($user, 'r', 1024, false, 'review');
        push($user, 'r', 0, true, 'review');
        $age = static fn (int $days) => Db::run("UPDATE items SET updated_at = ? WHERE user_id = ? AND kind = 'review'", [now_utc(-$days * 86400), $user['id']]);
        $age(29);
        push($user, 'r', 0, true, 'review');
        Sync::clearDeleted();
        check('A second delete keeps the time of the first', $kept() === 1
            && Db::value("SELECT updated_at FROM items WHERE user_id = ? AND kind = 'review'", [$user['id']]) < now_utc(-28 * 86400));
        $age(31);
        check('After 30 days it is not offered', $kept() === 0 && Sync::restore($user, ['items' => [['kind' => 'review', 'key' => 'r']]])['restored'] === 0);
        Sync::clearDeleted();
        check('and the cleanup clears its data, not the tombstone',
            Db::one("SELECT deleted, size, data FROM items WHERE user_id = ? AND kind = 'review'", [$user['id']]) == ['deleted' => 1, 'size' => 0, 'data' => null]);

        check('Uploads per account and day', push($user, 'c', 1500 * 1024) === 'rate_limited');

        passthru(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__FILE__) . ' full', $code);
        if ($code !== 0) $failures++;
    }
} finally {
    Db::run('DELETE FROM users WHERE id = ?', [$user['id']]);
    Db::run('DELETE FROM login_codes WHERE email = ?', [$email]);
}
if (!$full) echo $failures === 0 ? "\nAll limits hold.\n" : "\n$failures checks FAILED.\n";
exit($failures === 0 ? 0 : 1);
