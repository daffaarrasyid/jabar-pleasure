<?php

use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

/**
 * Fallback static file server for /storage/* when public/storage symlink is absent.
 */
Route::get('/storage/{path}', function (string $path) {
    $baseDir = realpath(storage_path('app/public'));
    if ($baseDir === false) {
        abort(404);
    }

    $target = realpath($baseDir . DIRECTORY_SEPARATOR . str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $path));
    if ($target === false || !str_starts_with($target, $baseDir . DIRECTORY_SEPARATOR) || !is_file($target)) {
        abort(404);
    }

    return response()->file($target);
})->where('path', '.*');
