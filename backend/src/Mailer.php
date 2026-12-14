<?php
declare(strict_types=1);

/**
 * Sends email. Drivers (config mail.driver):
 *  - log:  appends the message to storage/mail.log (local development, nothing is sent)
 *  - smtp: a small built-in SMTP client (SSL on 465 or STARTTLS on 587, AUTH LOGIN)
 *  - mail: PHP's mail() function
 */
final class Mailer
{
    public static function send(string $to, string $subject, string $text, string $html): void
    {
        $driver = (string) cfg('mail.driver', 'log');
        match ($driver) {
            'log' => self::sendLog($to, $subject, $text),
            'smtp' => self::sendSmtp($to, $subject, $text, $html),
            'mail' => self::sendMail($to, $subject, $text, $html),
            default => throw new ApiError(500, 'mail_config', "Unknown mail driver '$driver'."),
        };
    }

    private static function sendLog(string $to, string $subject, string $text): void
    {
        $dir = APP_ROOT . '/storage';
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $entry = sprintf("==== %s\nTo: %s\nSubject: %s\n\n%s\n\n", gmdate('c'), $to, $subject, $text);
        if (file_put_contents($dir . '/mail.log', $entry, FILE_APPEND | LOCK_EX) === false) {
            throw new ApiError(500, 'mail_failed', 'Could not write storage/mail.log. Check the folder permissions.');
        }
    }

    private static function sendMail(string $to, string $subject, string $text, string $html): void
    {
        [$headers, $body] = self::build($to, $subject, $text, $html, false);
        $ok = mail($to, self::encodeHeader($subject), $body, implode("\r\n", $headers), '-f' . cfg('mail.from_email'));
        if (!$ok) throw new ApiError(502, 'mail_failed', 'The email could not be sent. Try again later.');
    }

    private static function sendSmtp(string $to, string $subject, string $text, string $html): void
    {
        $host = (string) cfg('mail.smtp.host');
        $port = (int) cfg('mail.smtp.port', 465);
        $secure = (string) cfg('mail.smtp.secure', 'ssl');
        $timeout = (int) cfg('mail.smtp.timeout', 15);
        $verify = (bool) cfg('mail.smtp.verify_peer', true);
        $ctx = stream_context_create(['ssl' => [
            'verify_peer' => $verify, 'verify_peer_name' => $verify, 'allow_self_signed' => !$verify, 'peer_name' => $host,
        ]]);
        $remote = ($secure === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
        $fp = @stream_socket_client($remote, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $ctx);
        if (!$fp) self::smtpFail("connect to $remote failed: $errstr ($errno)");
        stream_set_timeout($fp, $timeout);
        try {
            self::expect($fp, [220]);
            $me = gethostname() ?: 'localhost';
            self::cmd($fp, "EHLO $me", [250]);
            if ($secure === 'tls') {
                self::cmd($fp, 'STARTTLS', [220]);
                if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) self::smtpFail('STARTTLS failed');
                self::cmd($fp, "EHLO $me", [250]);
            }
            $user = (string) cfg('mail.smtp.username', '');
            if ($user !== '') {
                self::cmd($fp, 'AUTH LOGIN', [334]);
                self::cmd($fp, base64_encode($user), [334]);
                self::cmd($fp, base64_encode((string) cfg('mail.smtp.password', '')), [235], 'AUTH (password hidden)');
            }
            $from = (string) cfg('mail.from_email');
            self::cmd($fp, "MAIL FROM:<$from>", [250]);
            self::cmd($fp, "RCPT TO:<$to>", [250, 251]);
            self::cmd($fp, 'DATA', [354]);
            [$headers, $body] = self::build($to, $subject, $text, $html, true);
            $message = implode("\r\n", $headers) . "\r\n\r\n" . $body;
            // dot-stuffing: a line starting with "." gets another "."
            $message = preg_replace('/^\./m', '..', $message);
            fwrite($fp, $message . "\r\n.\r\n");
            self::expect($fp, [250]);
            self::cmd($fp, 'QUIT', [221]);
        } finally {
            fclose($fp);
        }
    }

    /** @return array{0: string[], 1: string} headers and body */
    private static function build(string $to, string $subject, string $text, string $html, bool $withToSubject): array
    {
        $fromEmail = (string) cfg('mail.from_email');
        $fromName = (string) cfg('mail.from_name', cfg('app_name', 'Chess Stats'));
        $domain = substr(strrchr($fromEmail, '@') ?: '@localhost', 1);
        $boundary = 'b' . bin2hex(random_bytes(12));
        $headers = [
            'Date: ' . date(DATE_RFC2822),
            'From: ' . self::encodeHeader($fromName) . " <$fromEmail>",
            'Message-ID: <' . bin2hex(random_bytes(16)) . "@$domain>",
            'MIME-Version: 1.0',
            "Content-Type: multipart/alternative; boundary=\"$boundary\"",
        ];
        if ($withToSubject) {
            array_splice($headers, 2, 0, ["To: <$to>", 'Subject: ' . self::encodeHeader($subject)]);
        }
        $crlf = static fn (string $s): string => preg_replace("/\r\n|\r|\n/", "\r\n", $s);
        $body = "--$boundary\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n"
            . quoted_printable_encode($crlf($text)) . "\r\n"
            . "--$boundary\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n"
            . quoted_printable_encode($crlf($html)) . "\r\n"
            . "--$boundary--";
        return [$headers, $body];
    }

    private static function encodeHeader(string $s): string
    {
        return preg_match('/[^\x20-\x7e]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s;
    }

    /** @param resource $fp */
    private static function cmd($fp, string $line, array $codes, ?string $label = null): void
    {
        fwrite($fp, $line . "\r\n");
        self::expect($fp, $codes, $label ?? $line);
    }

    /** @param resource $fp */
    private static function expect($fp, array $codes, string $after = 'connect'): void
    {
        $reply = '';
        while (($line = fgets($fp, 1024)) !== false) {
            $reply .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') break; // last line of a multi-line reply
        }
        $code = (int) substr($reply, 0, 3);
        if (!in_array($code, $codes, true)) {
            self::smtpFail("after '" . (str_starts_with($after, 'AUTH') || strlen($after) > 60 ? 'AUTH' : $after) . "' got: " . trim($reply ?: 'no reply (timeout)'));
        }
    }

    private static function smtpFail(string $detail): never
    {
        error_log('Chess Stats API: SMTP ' . $detail);
        throw new ApiError(502, 'mail_failed', is_dev() ? "SMTP error: $detail" : 'The email could not be sent. Try again later.');
    }
}
