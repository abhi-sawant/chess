<?php
declare(strict_types=1);

// Loads the configuration, the classes in src/ and the JSON error handling. Included by public/index.php
// and by the scripts in tools/.

define('APP_ROOT', dirname(__DIR__));

spl_autoload_register(static function (string $class): void {
    $file = __DIR__ . '/' . $class . '.php';
    if (is_file($file)) require $file;
});

/** Reads a config value by dotted path, e.g. cfg('db.host') or cfg('limits.quota_bytes'). */
function cfg(string $path, mixed $default = null): mixed
{
    static $config = null;
    if ($config === null) {
        $file = getenv('CHESS_STATS_CONFIG') ?: APP_ROOT . '/config/config.php'; // the variable is for tools/limits-test.php
        if (!is_file($file)) {
            throw new ApiError(500, 'not_configured', 'The server is not configured yet: config/config.php is missing (copy config.example.php).');
        }
        $config = require $file;
    }
    $value = $config;
    foreach (explode('.', $path) as $part) {
        if (!is_array($value) || !array_key_exists($part, $value)) return $default;
        $value = $value[$part];
    }
    return $value;
}

function is_dev(): bool
{
    try {
        return cfg('env', 'production') === 'development';
    } catch (Throwable) {
        return false;
    }
}

/** Current UTC time as a MySQL DATETIME string, optionally shifted by $seconds. */
function now_utc(int $seconds = 0): string
{
    return gmdate('Y-m-d H:i:s', time() + $seconds);
}

/** A stored DATETIME as the app gets it: ISO 8601, UTC. */
function iso_utc(string $datetime): string
{
    return str_replace(' ', 'T', $datetime) . 'Z';
}
