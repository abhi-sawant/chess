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
        self::sendCode($email, $email, 'sign-in', 'Enter it in the app to sign in.', 'nobody can sign in without it');
        return ['ok' => true];
    }

    public static function verify(array $body): array
    {
        $email = self::email($body['email'] ?? null);
        $code = (string) ($body['code'] ?? '');
        self::checkCode($email, $email, $code);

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

    /** Step 1 of changing the account's email: sends a code to the new address, which proves that it is theirs. */
    public static function requestEmailChange(array $user, array $body): array
    {
        $email = self::email($body['email'] ?? null);
        if ($email === $user['email']) throw new ApiError(400, 'same_email', 'That is already the email of this account.');
        self::sendCode($email, self::changeSubject($user, $email), 'email change',
            'Enter it in the app to use this address for your account.', 'nothing changes without it');
        return ['ok' => true];
    }

    /** Step 2: the right code moves the account to the new address. Every sign-in stays valid. */
    public static function changeEmail(array $user, array $body): array
    {
        $email = self::email($body['email'] ?? null);
        self::checkCode($email, self::changeSubject($user, $email), (string) ($body['code'] ?? ''));
        try {
            Db::run('UPDATE users SET email = ? WHERE id = ?', [$email, $user['id']]);
        } catch (PDOException $e) {
            if ($e->getCode() !== '23000') throw $e;
            // only said to someone who can read mail sent to that address
            throw new ApiError(409, 'email_taken', 'There is already another account with that email.');
        }
        Db::run('DELETE FROM login_codes WHERE email IN (?, ?)', [$user['email'], self::changeSubject($user, $email)]);

        $app = (string) cfg('app_name', 'Chess Stats');
        $text = "The email of your $app account was changed to $email. Use that address to sign in from now on.\n\n"
            . "If you did not do this, contact the owner of the site.\n";
        try {
            Mailer::send($user['email'], "Your $app email was changed", $text, '<p>' . nl2br(htmlspecialchars($text)) . '</p>');
        } catch (Throwable $e) {
            error_log('Chess Stats API: the notice to the old address was not sent: ' . $e->getMessage()); // the change stands
        }
        return ['user' => ['id' => $user['id'], 'email' => $email]];
    }

    /** What a code for an email change is stored under, so that it is no use for signing in, nor the other way round. */
    private static function changeSubject(array $user, string $email): string
    {
        return 'change:' . hash('sha256', $user['id'] . '|' . $email);
    }

    /** Emails a new code that is valid for $subject. Earlier codes stay valid until they expire. */
    private static function sendCode(string $email, string $subject, string $what, string $use, string $ignore): void
    {
        RateLimit::hit('code-ip', Http::ip(), (int) cfg('limits.codes_per_ip_per_hour', 20));
        RateLimit::hit('code-email', $email, (int) cfg('limits.codes_per_email_per_hour', 5));
        RateLimit::hit('code-email-day', $email, (int) cfg('limits.codes_per_email_per_day', 10), 86400);

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $minutes = (int) cfg('limits.code_minutes', 10);
        Db::run('DELETE FROM login_codes WHERE email = ? AND expires_at <= ?', [$subject, now_utc()]);
        Db::run('INSERT INTO login_codes (email, code_hash, attempts, created_at, expires_at) VALUES (?, ?, 0, ?, ?)',
            [$subject, self::codeHash($subject, $code), now_utc(), now_utc($minutes * 60)]);

        $app = (string) cfg('app_name', 'Chess Stats');
        $spaced = substr($code, 0, 3) . ' ' . substr($code, 3);
        $text = "Your $app $what code is: $code\n\n"
            . "$use It expires in $minutes minutes.\n\n"
            . "If you did not ask for this code, you can ignore this email; $ignore.\n";
        $html = '<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1f2328;padding:24px">'
            . '<p style="margin:0 0 12px">Your ' . htmlspecialchars($app) . " $what code is:</p>"
            . '<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:0 0 16px">' . $spaced . '</p>'
            . "<p style=\"margin:0 0 12px\">$use It expires in $minutes minutes.</p>"
            . "<p style=\"margin:0;color:#666;font-size:13px\">If you did not ask for this code, you can ignore this email; $ignore.</p>"
            . '</body></html>';
        Mailer::send($email, "$code is your $app $what code", $text, $html);
    }

    /**
     * Throws unless $code is one of the live codes of $subject. The guess is counted against all of them before it is
     * compared, with their rows locked, so guesses sent at the same moment cannot share one try.
     */
    private static function checkCode(string $email, string $subject, string $code): void
    {
        RateLimit::hit('verify-ip', Http::ip(), (int) cfg('limits.verifies_per_ip_per_hour', 60));
        RateLimit::hit('verify-email', $email, (int) cfg('limits.verifies_per_email_per_hour', 20));
        $code = preg_replace('/\D/', '', $code);
        $max = (int) cfg('limits.code_attempts', 5);

        $rows = Db::tx(static function () use ($subject, $max): array {
            $rows = Db::all('SELECT id, code_hash, attempts FROM login_codes WHERE email = ? AND expires_at > ? AND attempts < ? FOR UPDATE',
                [$subject, now_utc(), $max]);
            foreach ($rows as $r) Db::run('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?', [$r['id']]);
            return $rows;
        });
        if (!$rows) throw new ApiError(400, 'code_expired', 'That code has expired. Request a new one.');
        $hash = self::codeHash($subject, $code);
        $left = false;
        foreach ($rows as $r) {
            if (strlen($code) === 6 && hash_equals($r['code_hash'], $hash)) return;
            if ((int) $r['attempts'] + 1 < $max) $left = true;
        }
        if (!$left) throw new ApiError(400, 'code_expired', 'Too many wrong codes. Request a new one.');
        throw new ApiError(400, 'invalid_code', 'That code is not right. Check the email and try again.');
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

    /** The signed-in browsers of the account, this one first. Nothing is stored that could name them. */
    public static function sessions(array $user): array
    {
        $rows = Db::all('SELECT id, created_at, last_used_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY id = ? DESC, last_used_at DESC, id DESC LIMIT 200',
            [$user['id'], now_utc(), $user['session_id']]);
        return ['sessions' => array_map(static fn ($r) => [
            'id' => (int) $r['id'],
            'createdAt' => iso_utc($r['created_at']),
            'lastUsedAt' => iso_utc($r['last_used_at']), // written at most once an hour, see user()
            'current' => (int) $r['id'] === (int) $user['session_id'],
        ], $rows)];
    }

    /** Ends one other sign-in of the account (`id`), or all of them (`others`). This one is ended by logout(). */
    public static function endSessions(array $user, array $body): array
    {
        $mine = [$user['id'], $user['session_id']];
        if (($body['others'] ?? false) === true) {
            $ended = Db::run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', $mine)->rowCount();
        } elseif (is_int($body['id'] ?? null)) {
            $ended = Db::run('DELETE FROM sessions WHERE user_id = ? AND id <> ? AND id = ?', [...$mine, $body['id']])->rowCount();
        } else {
            throw new ApiError(400, 'bad_request', 'Say which sign-in to end.');
        }
        return ['ended' => $ended];
    }

    private static function email(mixed $value): string
    {
        $email = strtolower(trim((string) $value));
        if ($email === '' || strlen($email) > 190 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw new ApiError(400, 'invalid_email', 'Enter a valid email address.');
        }
        return $email;
    }

    private static function codeHash(string $subject, string $code): string
    {
        $secret = (string) cfg('app_secret', '');
        if (strlen($secret) < 32 || str_starts_with($secret, 'CHANGE-ME')) {
            throw new ApiError(500, 'not_configured', 'Set app_secret in config/config.php to a long random string.');
        }
        return hash_hmac('sha256', $subject . '|' . $code, $secret);
    }
}
