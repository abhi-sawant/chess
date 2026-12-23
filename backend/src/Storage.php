<?php
declare(strict_types=1);

/** The disk space of all accounts together, so that no number of accounts can fill the hosting plan. */
final class Storage
{
    private const WARN_AT = 0.8;

    /** Size of the items table on the disk, as MySQL reports it (an estimate, which may be some hours old). */
    public static function used(): int
    {
        return (int) Db::value('SELECT DATA_LENGTH + INDEX_LENGTH FROM information_schema.TABLES
                                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', ['items']);
    }

    /** Throws when the site is full. */
    public static function requireSpace(): void
    {
        $limit = (int) cfg('limits.site_bytes', 10 * 1024 * 1024 * 1024);
        if ($limit <= 0) return;
        $used = self::used();
        if ($used < $limit) return;
        self::alert($used, $limit);
        throw new ApiError(507, 'site_full', 'The sync server is out of space. Your data is safe in this browser.');
    }

    /** Warns the owner when the space is running out. Called daily by tools/cleanup.php. Returns the bytes used. */
    public static function check(): int
    {
        $limit = (int) cfg('limits.site_bytes', 10 * 1024 * 1024 * 1024);
        $used = self::used();
        if ($limit > 0 && $used >= $limit * self::WARN_AT) self::alert($used, $limit);
        return $used;
    }

    /** At most once a day: a line in the PHP error log and, if config.php has an alert_email, an email. */
    private static function alert(int $used, int $limit): void
    {
        try {
            RateLimit::hit('storage-alert', 'site', 1, 86400);
        } catch (ApiError) {
            return;
        }
        $text = sprintf("The sync server stores %d MB of the %d MB allowed (limits.site_bytes in config.php).\n"
            . "At 100%% it accepts no new data. See \"Watching usage\" in SETUP.md.\n", $used / 1048576, $limit / 1048576);
        error_log('Chess Stats API: ' . trim($text));
        $to = (string) cfg('alert_email', '');
        if ($to === '') return;
        try {
            Mailer::send($to, cfg('app_name', 'Chess Stats') . ': sync storage is filling up', $text, '<p>' . nl2br(htmlspecialchars($text)) . '</p>');
        } catch (Throwable $e) {
            error_log('Chess Stats API: the storage alert was not sent: ' . $e->getMessage());
        }
    }
}
