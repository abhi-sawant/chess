<?php
// Chess Stats sync API configuration.
//
// Copy this file to config.php (same folder) and fill in the values. config.php is ignored by git
// and must never be committed or shared: it holds your database password and the app secret.
// See backend/SETUP.md for where each value comes from.

return [
    // 'development' shows error details in API responses; 'production' hides them (details go to the PHP error log).
    'env' => 'development',

    // A long random string. Used to hash login codes. Generate one with:
    //   php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
    // Changing it later only invalidates codes that are waiting to be entered (sign-ins stay valid).
    'app_secret' => 'CHANGE-ME-to-a-64-character-random-string',

    // The name shown in emails.
    'app_name' => 'Chess Stats',

    'db' => [
        'host' => '127.0.0.1',     // MilesWeb: usually 'localhost'
        'port' => 3306,
        'name' => 'chess_stats',   // MilesWeb: cPanel prefixes it, e.g. 'cpaneluser_chess_stats'
        'user' => 'chess_stats',   // MilesWeb: e.g. 'cpaneluser_chess'
        'pass' => '',
    ],

    // Web pages allowed to call this API (exact origins: scheme + host + optional port, no trailing slash).
    'cors_origins' => [
        'https://chess.slowatcoding.com',
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:4173',   // npm run preview
    ],

    // Gets one email a day while the stored data is above 80% of limits.site_bytes. Empty: only the PHP error log.
    'alert_email' => '',

    'mail' => [
        // 'log'  : write emails to backend/storage/mail.log instead of sending them (local development)
        // 'smtp' : send through an SMTP server (production, e.g. your MilesWeb mailbox)
        // 'mail' : PHP's built-in mail() function (fallback; often lands in spam)
        'driver' => 'log',
        'from_email' => 'noreply@slowatcoding.com',
        'from_name' => 'Chess Stats',
        'smtp' => [
            'host' => 'mail.slowatcoding.com',
            'port' => 465,               // 465 with 'ssl', or 587 with 'tls'
            'secure' => 'ssl',           // 'ssl', 'tls' or 'none'
            'username' => 'noreply@slowatcoding.com',
            'password' => '',
            'verify_peer' => true,       // set false only if the server's certificate does not match 'host'
            'timeout' => 15,
        ],
    ],

    'limits' => [
        'max_request_bytes' => 8 * 1024 * 1024,   // one push request
        'max_item_bytes' => 2 * 1024 * 1024,      // one stored item (compressed)
        'max_items_per_push' => 1000,
        'quota_bytes' => 1000 * 1024 * 1024,      // total storage per account (not shown to users)
        'session_days' => 180,                    // sign-in lasts this long after the last use
        'code_minutes' => 10,                     // a login code is valid this long
        'code_attempts' => 5,                     // wrong guesses before a code is thrown away
        'codes_per_email_per_hour' => 5,
        'codes_per_email_per_day' => 10,
        'codes_per_ip_per_hour' => 20,
        'verifies_per_ip_per_hour' => 60,
        'verifies_per_email_per_hour' => 20,
        'upload_mb_per_day' => 1500,              // what one account may send in a day (a full quota fits in it)
        // All accounts together, as the size of the items table on the disk. Uploads stop at it; deletes do not.
        // Set it below what your hosting plan leaves for MySQL. 0 turns it off.
        'site_bytes' => 10 * 1024 * 1024 * 1024,
    ],
];
