<?php
declare(strict_types=1);

// Chess Stats sync API: every request comes through this file (see .htaccess).

require dirname(__DIR__) . '/src/bootstrap.php';

ini_set('display_errors', '0');

set_exception_handler(static function (Throwable $e): void {
    if ($e instanceof ApiError) {
        $status = $e->status;
        $body = ['error' => $e->errorCode, 'message' => $e->getMessage()];
    } else {
        error_log('Chess Stats API: ' . $e);
        $status = 500;
        $body = ['error' => 'server_error', 'message' => is_dev() ? $e->getMessage() : 'Something went wrong on the server.'];
    }
    if (!headers_sent()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
    }
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
});

set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) return false;
    throw new ErrorException($message, 0, $severity, $file, $line);
});

Http::start();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$route = $method . ' ' . Http::path();

$result = match ($route) {
    'GET /', 'GET /health' => [
        'ok' => true,
        'service' => 'chess-stats-sync',
        'time' => gmdate('c'),
        'db' => (int) Db::value('SELECT 1') === 1,
    ],
    'POST /auth/request-code' => Auth::requestCode(Http::body()),
    'POST /auth/verify' => Auth::verify(Http::body()),
    'POST /auth/logout' => Auth::logout(),
    'GET /me' => Account::me(Auth::user()),
    'POST /account/request-email-code' => Auth::requestEmailChange(Auth::user(), Http::body()),
    'POST /account/email' => Auth::changeEmail(Auth::user(), Http::body()),
    'GET /account/sessions' => Auth::sessions(Auth::user()),
    'POST /account/sessions/end' => Auth::endSessions(Auth::user(), Http::body()),
    'DELETE /account' => Account::delete(Auth::user()),
    'GET /sync/pull' => Sync::pull(Auth::user()),
    'POST /sync/push' => Sync::push(Auth::user(), Http::body()),
    'GET /sync/deleted' => Sync::deleted(Auth::user()),
    'POST /sync/restore' => Sync::restore(Auth::user(), Http::body()),
    'DELETE /sync/data' => Sync::wipe(Auth::user()),
    default => throw new ApiError(404, 'not_found', "No such endpoint: $route"),
};

Http::json($result);
