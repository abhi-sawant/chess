<?php
declare(strict_types=1);

// End-to-end test of a running API. Local use: the server must use the 'log' mail driver, because the
// test reads the sign-in code from backend/storage/mail.log.
//
//   C:\xampp\php\php.exe backend\tools\smoke-test.php http://localhost:8080
//
// It creates a throwaway account (smoke-<random>@example.test), exercises every endpoint and deletes
// the account at the end.

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$base = rtrim($argv[1] ?? 'http://localhost:8080', '/');
$mailLog = dirname(__DIR__) . '/storage/mail.log';
$failures = 0;
$step = 0;

function call(string $method, string $path, ?array $body = null, ?string $token = null, array $extraHeaders = []): array
{
    global $base;
    $ch = curl_init($base . $path);
    $headers = ['Accept: application/json', 'Origin: http://localhost:5173', ...$extraHeaders];
    if ($token) $headers[] = "Authorization: Bearer $token";
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => 30,
    ]);
    $raw = curl_exec($ch);
    if ($raw === false) { fwrite(STDERR, "Request failed: " . curl_error($ch) . "\n"); exit(2); }
    $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $hsize = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    $head = substr($raw, 0, $hsize);
    $json = json_decode(substr($raw, $hsize), true);
    return ['status' => $status, 'body' => is_array($json) ? $json : ['raw' => substr($raw, $hsize)], 'headers' => $head];
}

function check(string $label, bool $ok, mixed $detail = null): void
{
    global $failures, $step;
    $step++;
    echo ($ok ? "  ok   " : "  FAIL ") . str_pad((string) $step, 2, ' ', STR_PAD_LEFT) . ". $label";
    if (!$ok) {
        $failures++;
        echo "\n         " . json_encode($detail, JSON_UNESCAPED_SLASHES);
    }
    echo "\n";
}

function latestCode(string $email): ?string
{
    global $mailLog;
    clearstatcache();
    if (!is_file($mailLog)) return null;
    $log = file_get_contents($mailLog);
    $pos = strrpos($log, "To: $email\n");
    if ($pos === false) return null;
    return preg_match('/code is: (\d{6})/', substr($log, $pos), $m) ? $m[1] : null;
}

/** Signs in again with a new code. */
function signIn(string $email): string
{
    call('POST', '/auth/request-code', ['email' => $email]);
    $r = call('POST', '/auth/verify', ['email' => $email, 'code' => latestCode($email)]);
    return $r['body']['token'] ?? '';
}

function item(string $kind, string $key, string $stamp, mixed $value): array
{
    return ['kind' => $kind, 'key' => $key, 'stamp' => $stamp, 'deleted' => false, 'data' => base64_encode(gzencode(json_encode($value)))];
}

echo "Chess Stats API smoke test against $base\n";

$r = call('GET', '/health');
check('GET /health answers and reaches the database', $r['status'] === 200 && ($r['body']['db'] ?? false) === true, $r['body']);
check('CORS header for an allowed origin', stripos($r['headers'], 'Access-Control-Allow-Origin: http://localhost:5173') !== false, $r['headers']);

$r = call('OPTIONS', '/sync/push', null, null, ['Access-Control-Request-Method: POST', 'Access-Control-Request-Headers: authorization, content-type']);
check('CORS preflight returns 204', $r['status'] === 204, $r['status']);

$r = call('GET', '/me');
check('GET /me without a token is 401', $r['status'] === 401, $r['body']);

$r = call('POST', '/auth/request-code', ['email' => 'not-an-email']);
check('Invalid email is rejected', $r['status'] === 400 && $r['body']['error'] === 'invalid_email', $r['body']);

$email = 'smoke-' . bin2hex(random_bytes(4)) . '@example.test';
$r = call('POST', '/auth/request-code', ['email' => $email]);
check("Code requested for $email", $r['status'] === 200, $r['body']);
$code = latestCode($email);
check('Code found in storage/mail.log (mail driver must be "log")', $code !== null, $mailLog);
if ($code === null) { echo "Stopping: cannot continue without the code.\n"; exit(1); }

$wrong = $code === '000000' ? '111111' : '000000';
$r = call('POST', '/auth/verify', ['email' => $email, 'code' => $wrong]);
check('Wrong code is rejected', $r['status'] === 400 && $r['body']['error'] === 'invalid_code', $r['body']);

$r = call('POST', '/auth/verify', ['email' => strtoupper($email), 'code' => substr($code, 0, 3) . ' ' . substr($code, 3)]);
$token = $r['body']['token'] ?? null;
check('Right code signs in (email case and spaces ignored)', $r['status'] === 200 && is_string($token), $r['body']);
if (!$token) exit(1);

$r = call('POST', '/auth/verify', ['email' => $email, 'code' => $code]);
check('A code works only once', $r['status'] === 400, $r['body']);

$r = call('GET', '/me', null, $token);
check('GET /me returns the account', $r['status'] === 200 && $r['body']['user']['email'] === $email, $r['body']);

// first pull: new account, epoch handshake
$r = call('GET', '/sync/pull?since=0&epoch=0', null, $token);
$epoch = $r['body']['epoch'] ?? 0;
check('First pull is empty and reports reset + epoch', $r['status'] === 200 && $r['body']['items'] === [] && $r['body']['reset'] === true && $epoch >= 1, $r['body']);

$game = ['id' => 'g1', 'moves' => ['e4', 'e5']];
$r = call('POST', '/sync/push', ['epoch' => $epoch, 'items' => [
    item('game', 'g1', '1', $game),
    item('review', 'g1', '2|2026-01-01T00:00:00Z', ['gameId' => 'g1', 'plies' => []]),
    item('setting', 'usernames', 'abc', [['platform' => 'chesscom', 'name' => 'me']]),
]], $token);
check('Push 3 items', $r['status'] === 200 && $r['body']['cursor'] === 3, $r['body']);

$r = call('GET', '/sync/pull?since=0&epoch=0&limit=1', null, $token);
$r2 = call('GET', "/sync/pull?since=1&epoch=$epoch&limit=2", null, $token);
check('A device that starts from zero gets the settings first, and again in their place',
    array_column($r['body']['items'], 'kind') === ['setting', 'game'] && $r['body']['cursor'] === 1 && $r['body']['more'] === true
    && array_column($r2['body']['items'], 'kind') === ['review', 'setting'], [$r['body'], $r2['body']]);

$r = call('POST', '/sync/push', ['epoch' => $epoch, 'items' => [['kind' => 'game', 'key' => 'never-seen', 'stamp' => '1', 'deleted' => true]]], $token);
check('A delete of an unknown item stores nothing', $r['status'] === 200 && $r['body']['cursor'] === 3, $r['body']);

$r = call('POST', '/sync/push', ['epoch' => $epoch + 5, 'items' => []], $token);
check('Push with a stale epoch is 409', $r['status'] === 409, $r['body']);

$r = call('POST', '/sync/push', ['epoch' => $epoch, 'items' => [['kind' => 'nope', 'key' => 'x', 'stamp' => '1', 'data' => 'eA==']]], $token);
check('Unknown kind is rejected', $r['status'] === 400, $r['body']);

$r = call('GET', "/sync/pull?since=0&epoch=$epoch&limit=2", null, $token);
check('Paged pull returns 2 items and more=true', $r['status'] === 200 && count($r['body']['items']) === 2 && $r['body']['more'] === true && $r['body']['cursor'] === 2, $r['body']);
$back = json_decode(gzdecode(base64_decode($r['body']['items'][0]['data'])), true);
check('Data round-trips unchanged', $back === $game, $back);

$r = call('GET', "/sync/pull?since=2&epoch=$epoch", null, $token);
check('Next page returns the rest', count($r['body']['items'] ?? []) === 1 && $r['body']['more'] === false && $r['body']['cursor'] === 3, $r['body']);

$r = call('POST', '/sync/push', ['epoch' => $epoch, 'items' => [['kind' => 'game', 'key' => 'g1', 'stamp' => '1', 'deleted' => true]]], $token);
check('Push a delete (tombstone)', $r['status'] === 200 && $r['body']['cursor'] === 4, $r['body']);

$r = call('GET', "/sync/pull?since=3&epoch=$epoch", null, $token);
$t = $r['body']['items'][0] ?? [];
check('Pull sees the tombstone', ($t['deleted'] ?? false) === true && $t['data'] === null && $t['key'] === 'g1', $r['body']);

$r = call('GET', '/me', null, $token);
check('Usage counts live items only', ($r['body']['usage']['kinds']['review'] ?? 0) === 1 && !isset($r['body']['usage']['kinds']['game']), $r['body']);

// deleted reviews and annotations can be restored
$review = item('review', 'g1', '2|2026-01-01T00:00:00Z', ['gameId' => 'g1', 'plies' => []]);
$gone = ['deleted' => true, 'data' => null];
$r = call('POST', '/sync/push', ['epoch' => $epoch, 'items' => [array_merge($review, $gone)]], $token);
check('Push a delete of a review', $r['status'] === 200 && $r['body']['cursor'] === 5, $r['body']);
$r = call('GET', "/sync/pull?since=4&epoch=$epoch", null, $token);
check('Its tombstone has no data', array_column($r['body']['items'], 'data') === [null] && $r['body']['items'][0]['deleted'] === true, $r['body']);
$r = call('GET', '/me', null, $token);
check('GET /me counts what can be restored', $r['body']['deleted'] === ['review' => 1] && !isset($r['body']['usage']['kinds']['review']), $r['body']);
$r = call('GET', '/sync/deleted', null, $token);
$d = $r['body']['items'][0] ?? [];
check('GET /sync/deleted lists the review, not the game', count($r['body']['items']) === 1 && $d['kind'] === 'review' && $d['key'] === 'g1'
    && abs(strtotime($d['deletedAt']) - time()) < 120 && $r['body']['more'] === false, $r['body']);
$r = call('GET', '/sync/deleted?after=' . $r['body']['cursor'], null, $token);
check('The page after it is empty', $r['body']['items'] === [], $r['body']);
$r = call('POST', '/sync/restore', ['items' => [['kind' => 'review', 'key' => 'g1'], ['kind' => 'game', 'key' => 'g1'], ['kind' => 'review', 'key' => 'nope']]], $token);
check('Restore brings back what was kept only', $r['status'] === 200 && $r['body']['restored'] === 1, $r['body']);
$r = call('GET', "/sync/pull?since=5&epoch=$epoch", null, $token);
check('A pull then has the review again, unchanged', count($r['body']['items']) === 1 && $r['body']['items'][0] == $review && $r['body']['cursor'] === 6, $r['body']);
$r = call('POST', '/sync/restore', ['items' => ['x']], $token);
check('A malformed restore is 400', $r['status'] === 400, $r['body']);
$r = call('GET', '/sync/deleted');
check('Restoring needs a sign-in', $r['status'] === 401, $r['body']);

$big = base64_encode(random_bytes(3 * 1024 * 1024));
$r = call('POST', '/sync/push', ['epoch' => $epoch, 'items' => [['kind' => 'review', 'key' => 'big', 'stamp' => '1', 'data' => $big]]], $token);
check('Oversized item is rejected with 413', $r['status'] === 413, $r['body']);

$other = signIn($email); // a second device
$r = call('GET', '/me', null, $other);
check('A second device can sign in to the same account', $r['status'] === 200 && $other !== $token, $r['body']);

// signed-in browsers: a second account with three of them, and $token as the outsider
$many = 'smoke-' . bin2hex(random_bytes(4)) . '@example.test';
$here = signIn($many);
$others = [signIn($many), signIn($many)];
$r = call('GET', '/account/sessions', null, $here);
$list = $r['body']['sessions'] ?? [];
check('GET /account/sessions lists the three, this one first', array_column($list, 'current') === [true, false, false] && !str_contains(json_encode($r['body']), 'token'), $r['body']);
$r = call('POST', '/account/sessions/end', ['id' => $list[0]['id']], $here);
$r2 = call('POST', '/account/sessions/end', ['id' => $list[0]['id']], $token);
check('Neither this sign-in nor one of another account is ended', $r['body']['ended'] === 0 && $r2['body']['ended'] === 0
    && call('GET', '/me', null, $here)['body']['sessions'] === 3, [$r['body'], $r2['body']]);
$r = call('POST', '/account/sessions/end', ['id' => $list[1]['id']], $here);
$left = array_map(static fn ($t) => call('GET', '/me', null, $t)['status'], [$here, ...$others]);
check('One other sign-in can be ended', $r['body']['ended'] === 1 && $left[0] === 200 && array_sum($left) === 801, [$r['body'], $left]);
$r = call('POST', '/account/sessions/end', [], $here);
check('Ending sessions without saying which is 400', $r['status'] === 400, $r['body']);
$r = call('POST', '/account/sessions/end', ['others' => true], $here);
$left = array_map(static fn ($t) => call('GET', '/me', null, $t)['status'], [$here, ...$others, $token, $other]);
check('"others" ends all but this one, of this account only', $r['body']['ended'] === 1 && $left === [200, 401, 401, 200, 200], [$r['body'], $left]);
call('DELETE', '/account', null, $here);

$r = call('DELETE', '/sync/data', null, $token);
check('Wipe cloud data', $r['status'] === 200, $r['body']);
$r = call('GET', '/me', null, $token);
$r2 = call('POST', '/sync/push', ['epoch' => $epoch + 1, 'items' => [item('game', 'g1', '1', $game)]], $other);
check('The wipe ends every sign-in, so no device can upload its copy again', $r['status'] === 401 && $r2['status'] === 401, [$r['body'], $r2['body']]);
$r = call('POST', '/auth/logout', null, $token);
check('An older app that logs out after the wipe gets an ok', $r['status'] === 200, $r['body']);

$token = signIn($email);
$r = call('GET', "/sync/pull?since=4&epoch=$epoch", null, $token);
check('After a wipe, pull reports reset with a new epoch and no items', $r['body']['reset'] === true && $r['body']['epoch'] === $epoch + 1 && $r['body']['items'] === [], $r['body']);

$r = call('POST', '/auth/logout', null, $token);
$r2 = call('GET', '/me', null, $token);
check('Logout ends the session', $r['status'] === 200 && $r2['status'] === 401, $r2['body']);

// sign in again to change the email and delete the account
$token = signIn($email);

$new = 'smoke-' . bin2hex(random_bytes(4)) . '@example.test';
$r = call('POST', '/account/request-email-code', ['email' => $new], $token);
$code = latestCode($new);
check('A code for a new email goes to the new address', $r['status'] === 200 && $code !== null, $r['body']);
$r = call('POST', '/auth/verify', ['email' => $new, 'code' => $code]);
check('That code does not sign in', $r['status'] === 400, $r['body']);
$r = call('POST', '/account/email', ['email' => $email . '.x', 'code' => $code], $token);
check('Nor does it fit another address', $r['status'] === 400, $r['body']);
$r = call('POST', '/account/email', ['email' => $new, 'code' => $code], $token);
$r2 = call('GET', '/me', null, $token);
check('The code changes the email and the sign-in stays', $r['status'] === 200 && ($r2['body']['user']['email'] ?? '') === $new, [$r['body'], $r2['body']]);
check('The old address is told', str_contains(substr(file_get_contents($mailLog), strrpos(file_get_contents($mailLog), "To: $email\n") ?: 0), "changed to $new"));

// two more codes for a third address: both are valid, and wrong guesses count against both
$third = 'smoke-' . bin2hex(random_bytes(4)) . '@example.test';
call('POST', '/auth/request-code', ['email' => $third]);
$one = latestCode($third);
call('POST', '/auth/request-code', ['email' => $third]);
$two = latestCode($third);
$r = call('POST', '/account/request-email-code', ['email' => $third], $token);
$change = latestCode($third);
$r = call('POST', '/auth/verify', ['email' => $third, 'code' => $one]);
check('An earlier code still works after a new one was sent', $r['status'] === 200, $r['body']);
$thirdToken = $r['body']['token'] ?? '';
$r = call('POST', '/account/email', ['email' => $third, 'code' => $change], $token);
check('An email that has an account cannot be taken', $r['status'] === 409 && $r['body']['error'] === 'email_taken', $r['body']);

call('POST', '/auth/request-code', ['email' => $third]);
$code = latestCode($third);
$wrong = $code === '000000' ? '111111' : '000000';
$multi = curl_multi_init();
$guesses = [];
for ($i = 0; $i < 8; $i++) {
    $ch = curl_init($base . '/auth/verify');
    curl_setopt_array($ch, [CURLOPT_POSTFIELDS => json_encode(['email' => $third, 'code' => $wrong]), CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30]);
    curl_multi_add_handle($multi, $ch);
    $guesses[] = $ch;
}
do { curl_multi_exec($multi, $active); curl_multi_select($multi); } while ($active);
$errors = array_count_values(array_map(static fn ($ch) => json_decode((string) curl_multi_getcontent($ch), true)['error'] ?? '?', $guesses));
check('Of 8 wrong guesses at once only 4 may be followed by another', ($errors['invalid_code'] ?? 0) === 4 && ($errors['code_expired'] ?? 0) === 4, $errors);
$r = call('POST', '/auth/verify', ['email' => $third, 'code' => $code]);
check('After five wrong guesses the right code is refused too', $r['status'] === 400 && $r['body']['error'] === 'code_expired', $r['body']);
call('DELETE', '/account', null, $thirdToken);

$r = call('DELETE', '/account', null, $token);
$r2 = call('GET', '/me', null, $token);
check('Delete account removes it and its sessions', $r['status'] === 200 && $r2['status'] === 401, $r2['body']);

$r = call('GET', '/nope');
check('Unknown endpoint is 404 JSON', $r['status'] === 404 && $r['body']['error'] === 'not_found', $r['body']);

echo $failures === 0 ? "\nAll $step checks passed.\n" : "\n$failures of $step checks FAILED.\n";
exit($failures === 0 ? 0 : 1);
