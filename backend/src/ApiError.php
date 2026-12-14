<?php
declare(strict_types=1);

/** An error the API reports to the client as JSON: {"error": code, "message": text} with an HTTP status. */
final class ApiError extends RuntimeException
{
    public function __construct(public readonly int $status, public readonly string $errorCode, string $message)
    {
        parent::__construct($message);
    }
}
