<?php
declare(strict_types=1);

/** Fixed-window counters stored in MySQL (no Redis on shared hosting). */
final class RateLimit
{
    /**
     * Counts one hit for $subject (an email or IP) under the rule $name (e.g. "code-email"); throws 429 once
     * more than $limit hits land in the current window. Subjects are stored hashed.
     */
    public static function hit(string $name, string $subject, int $limit, int $windowSeconds = 3600): void
    {
        $now = time();
        $window = $now - ($now % $windowSeconds);
        $key = $name . ':' . hash('sha256', $name . '|' . $subject);
        // hits is assigned before window_start, so it still compares against the old window
        Db::run(
            'INSERT INTO rate_limits (bucket, window_start, hits) VALUES (?, ?, 1)
             ON DUPLICATE KEY UPDATE hits = IF(window_start = VALUES(window_start), hits + 1, 1),
                                     window_start = VALUES(window_start)',
            [$key, $window]
        );
        $hits = (int) Db::value('SELECT hits FROM rate_limits WHERE bucket = ?', [$key]);
        if ($hits > $limit) {
            $wait = (int) ceil(($window + $windowSeconds - $now) / 60);
            throw new ApiError(429, 'rate_limited', "Too many attempts. Try again in about $wait minute" . ($wait === 1 ? '' : 's') . '.');
        }
    }
}
