<?php
declare(strict_types=1);

/**
 * Passwordless sign-in: the user asks for a 6-digit code by email, then trades it for a session token.
 * Accounts are created on the first successful sign-in. Tokens are random; only their SHA-256 is stored.
 */
final class Auth
{
    public static function requestCode(array $body): array
    {
        $email = self::email($body['email'] ?? null);
        RateLimit::hit('code-ip', Http::ip(), (int) cfg('limits.codes_per_ip_per_hour', 20));
        RateLimit::hit('code-email', $email, (int) cfg('limits.codes_per_email_per_hour', 5));

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $minutes = (int) cfg('limits.code_minutes', 10);
        Db::tx(static function () use ($email, $code, $minutes): void {
            Db::run('DELETE FROM login_codes WHERE email = ?', [$email]);
            Db::run('INSERT INTO login_codes (email, code_hash, attempts, created_at, expires_at) VALUES (?, ?, 0, ?, ?)',
                [$email, self::codeHash($email, $code), now_utc(), now_utc($minutes * 60)]);
        });

        $app = (string) cfg('app_name', 'Chess Stats');
        $spaced = substr($code, 0, 3) . ' ' . substr($code, 3);
        $text = "Your $app sign-in code is: $code\n\n"
            . "Enter it in the app to sign in. It expires in $minutes minutes.\n\n"
            . "If you did not ask for this code, you can ignore this email; nobody can sign in without it.\n";
        $html = '<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1f2328;padding:24px">'
            . '<p style="margin:0 0 12px">Your ' . htmlspecialchars($app) . ' sign-in code is:</p>'
            . '<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:0 0 16px">' . $spaced . '</p>'
            . '<p style="margin:0 0 12px">Enter it in the app to sign in. It expires in ' . $minutes . ' minutes.</p>'
            . '<p style="margin:0;color:#666;font-size:13px">If you did not ask for this code, you can ignore this email; nobody can sign in without it.</p>'
            . '</body></html>';
        Mailer::send($email, "$code is your $app sign-in code", $text, $html);
        return ['ok' => true];
    }

    public static function verify(array $body): array
    {
        $email = self::email($body['email'] ?? null);
        $code = preg_replace('/\D/', '', (string) ($body['code'] ?? ''));
        RateLimit::hit('verify-ip', Http::ip(), (int) cfg('limits.verifies_per_ip_per_hour', 60));

        $row = Db::one('SELECT id, code_hash, attempts FROM login_codes WHERE email = ? AND expires_at > ? ORDER BY id DESC LIMIT 1',
            [$email, now_utc()]);
        if (!$row) throw new ApiError(400, 'code_expired', 'That code has expired. Request a new one.');
        if (strlen($code) !== 6 || !hash_equals($row['code_hash'], self::codeHash($email, $code))) {
            $attempts = (int) $row['attempts'] + 1;
            if ($attempts >= (int) cfg('limits.code_attempts', 5)) {
                Db::run('DELETE FROM login_codes WHERE id = ?', [$row['id']]);
                throw new ApiError(400, 'code_expired', 'Too many wrong codes. Request a new one.');
            }
            Db::run('UPDATE login_codes SET attempts = ? WHERE id = ?', [$attempts, $row['id']]);
            throw new ApiError(400, 'invalid_code', 'That code is not right. Check the email and try again.');
        }

        return Db::tx(static function () use ($email): array {
            Db::run('DELETE FROM login_codes WHERE email = ?', [$email]);
            Db::run('INSERT IGNORE INTO users (email, created_at, last_seen_at) VALUES (?, ?, ?)', [$email, now_utc(), now_utc()]);
            $user = Db::one('SELECT id, email, created_at FROM users WHERE email = ?', [$email]);
            $token = bin2hex(random_bytes(32));
            $days = (int) cfg('limits.session_days', 180);
            Db::run('INSERT INTO sessions (user_id, token_hash, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)',
                [$user['id'], hash('sha256', $token), now_utc(), now_utc(), now_utc($days * 86400)]);
            return ['token' => $token, 'user' => ['id' => (int) $user['id'], 'email' => $user['email']]];
        });
    }

    /** The signed-in user for this request (id, email, created_at); throws 401 when the token is missing or invalid. */
    public static function user(): array
    {
        $token = Http::bearer();
        if ($token === null) throw new ApiError(401, 'unauthorized', 'Sign in first.');
        $row = Db::one(
            'SELECT s.id AS session_id, s.last_used_at, u.id, u.email, u.created_at
               FROM sessions s JOIN users u ON u.id = s.user_id
              WHERE s.token_hash = ? AND s.expires_at > ?',
            [hash('sha256', $token), now_utc()]
        );
        if (!$row) throw new ApiError(401, 'unauthorized', 'Your sign-in has expired. Sign in again.');
        // sliding expiry, written at most once an hour
        if (strtotime($row['last_used_at'] . ' UTC') < time() - 3600) {
            $days = (int) cfg('limits.session_days', 180);
            Db::run('UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE id = ?', [now_utc(), now_utc($days * 86400), $row['session_id']]);
            Db::run('UPDATE users SET last_seen_at = ? WHERE id = ?', [now_utc(), $row['id']]);
        }
        $row['id'] = (int) $row['id'];
        return $row;
    }

    public static function logout(): array
    {
        $token = Http::bearer();
        if ($token !== null) Db::run('DELETE FROM sessions WHERE token_hash = ?', [hash('sha256', $token)]);
        return ['ok' => true];
    }

    private static function email(mixed $value): string
    {
        $email = strtolower(trim((string) $value));
        if ($email === '' || strlen($email) > 190 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw new ApiError(400, 'invalid_email', 'Enter a valid email address.');
        }
        return $email;
    }

    private static function codeHash(string $email, string $code): string
    {
        $secret = (string) cfg('app_secret', '');
        if (strlen($secret) < 32 || str_starts_with($secret, 'CHANGE-ME')) {
            throw new ApiError(500, 'not_configured', 'Set app_secret in config/config.php to a long random string.');
        }
        return hash_hmac('sha256', $email . '|' . $code, $secret);
    }
}
