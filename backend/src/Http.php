<?php
declare(strict_types=1);

/** Request and response helpers: CORS, JSON in and out, the Bearer token. */
final class Http
{
    /** Sends the headers every response needs; answers CORS preflight (OPTIONS) requests and stops. */
    public static function start(): void
    {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
        // The app runs cross-origin isolated (COEP require-corp); this lets it read our responses.
        header('Cross-Origin-Resource-Policy: cross-origin');

        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        $allowed = [];
        try {
            $allowed = (array) cfg('cors_origins', []);
        } catch (Throwable) {
            // not configured yet: no CORS headers, the error handler explains
        }
        if ($origin !== '' && in_array($origin, $allowed, true)) {
            header('Access-Control-Allow-Origin: ' . $origin);
            header('Vary: Origin');
            header('Access-Control-Allow-Headers: Authorization, Content-Type');
            header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
            header('Access-Control-Max-Age: 86400');
        }
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }

    public static function json(array $data, int $status = 200): never
    {
        http_response_code($status);
        echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        exit;
    }

    /** The JSON request body as an array. */
    public static function body(): array
    {
        $max = (int) cfg('limits.max_request_bytes', 8 * 1024 * 1024);
        $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
        if ($len > $max) throw new ApiError(413, 'too_large', 'Request is too large.');
        $raw = file_get_contents('php://input', false, null, 0, $max + 1);
        if ($raw === false || $raw === '') return [];
        if (strlen($raw) > $max) throw new ApiError(413, 'too_large', 'Request is too large.');
        $data = json_decode($raw, true);
        if (!is_array($data)) throw new ApiError(400, 'bad_json', 'Request body must be a JSON object.');
        return $data;
    }

    /** The token from "Authorization: Bearer <token>", or null. */
    public static function bearer(): ?string
    {
        $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if ($header === '' && function_exists('getallheaders')) {
            foreach (getallheaders() as $name => $value) {
                if (strcasecmp($name, 'Authorization') === 0) { $header = $value; break; }
            }
        }
        if (preg_match('/^Bearer\s+([A-Za-z0-9]{20,128})$/', trim($header), $m)) return $m[1];
        return null;
    }

    public static function ip(): string
    {
        return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    }

    /** The request path without the folder the API is installed in, e.g. "/sync/pull". */
    public static function path(): string
    {
        $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        $base = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
        if ($base !== '' && str_starts_with($path, $base)) $path = substr($path, strlen($base));
        if (str_starts_with($path, '/index.php')) $path = substr($path, strlen('/index.php'));
        $path = '/' . trim($path, '/');
        return $path;
    }
}
