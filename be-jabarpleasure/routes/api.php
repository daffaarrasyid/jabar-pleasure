<?php

use App\Http\Controllers\AdminDashboardController;
use App\Http\Controllers\AdminMediaController;
use App\Http\Controllers\AdminUserController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\CheckInController;
use App\Http\Controllers\DestinationController;
use App\Http\Controllers\FeedbackController;
use App\Http\Controllers\ItineraryController;
use App\Http\Controllers\JournalMediaController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\PoiSubmissionController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\SystemSettingController;
use App\Http\Controllers\UserBehaviorLogController;
use App\Http\Controllers\WishlistController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Public Authentication & Onboarding Routes
|--------------------------------------------------------------------------
*/
Route::post('/register', [AuthController::class, 'register']);
Route::post('/auth/register', [AuthController::class, 'register']);

Route::post('/login', [AuthController::class, 'login']);
Route::post('/auth/login', [AuthController::class, 'login']);

Route::get('/categories', [AuthController::class, 'categories']);
Route::get('/regencies', [DestinationController::class, 'regencies']);
Route::post('/submissions/resolve-gmaps', [PoiSubmissionController::class, 'resolveGmapsUrl']);
Route::get('/help-center', [ProfileController::class, 'helpCenter']);
Route::get('/settings/gps', [SystemSettingController::class, 'getGpsPolicy']);
Route::post('/user/preferences', [AuthController::class, 'savePreferences']);

/*
|--------------------------------------------------------------------------
| Public Destination Endpoints (Visitor & Authenticated)
|--------------------------------------------------------------------------
*/
Route::get('/destinations', [DestinationController::class, 'index']);
Route::get('/destinations/featured', [DestinationController::class, 'featured']);
Route::get('/destinations/nearby', [DestinationController::class, 'nearby']);
Route::get('/destinations/search', [DestinationController::class, 'search']);
Route::get('/destinations/{slug}', [DestinationController::class, 'show']);
Route::get('/trips/{id}/timelapse', [ItineraryController::class, 'timelapse']);
Route::post('/behavior-logs', [UserBehaviorLogController::class, 'store']);

/*
|--------------------------------------------------------------------------
| Profile & Protected Routes (Sanctum Authenticated)
|--------------------------------------------------------------------------
*/
Route::middleware('auth:sanctum')->group(function () {
    Route::post('/logout', [AuthController::class, 'logout']);

    Route::get('/user', function (Request $request) {
        return response()->json([
            'status' => 'success',
            'data' => $request->user()->load('categories'),
        ]);
    });

    Route::get('/user/profile', [ProfileController::class, 'show']);
    Route::post('/user/profile', [ProfileController::class, 'update']);
    Route::put('/user/profile', [ProfileController::class, 'update']);
    Route::put('/user/password', [ProfileController::class, 'updatePassword']);
    Route::put('/user/preferences', [ProfileController::class, 'updatePreferences']);
    Route::put('/user/notifications-setting', [ProfileController::class, 'updateNotificationSetting']);
    Route::put('/user/location-permission', [ProfileController::class, 'updateLocationPermission']);

    Route::get('/profile', [ProfileController::class, 'show']);
    Route::post('/profile', [ProfileController::class, 'update']);
    Route::put('/profile', [ProfileController::class, 'update']);
    Route::put('/profile/password', [ProfileController::class, 'updatePassword']);

    /*
    |--------------------------------------------------------------------------
    | Itinerary Endpoints (Authenticated)
    |--------------------------------------------------------------------------
    */
    Route::get('/itineraries', [ItineraryController::class, 'index']);
    Route::post('/itineraries', [ItineraryController::class, 'store']);
    Route::get('/itineraries/reminders/check', [ItineraryController::class, 'checkReminders']);
    Route::post('/itineraries/reminders/check', [ItineraryController::class, 'checkReminders']);
    Route::get('/itineraries/{id}', [ItineraryController::class, 'show']);
    Route::get('/itineraries/{id}/timelapse', [ItineraryController::class, 'timelapse']);
    Route::get('/trips/{id}/timelapse', [ItineraryController::class, 'timelapse']);
    Route::put('/itineraries/{id}', [ItineraryController::class, 'update']);
    Route::post('/itineraries/{id}/complete', [ItineraryController::class, 'complete']);
    Route::patch('/itineraries/{id}/complete', [ItineraryController::class, 'complete']);
    Route::delete('/itineraries/{id}', [ItineraryController::class, 'destroy']);

    /*
    |--------------------------------------------------------------------------
    | Journal Media Endpoints (Authenticated)
    |--------------------------------------------------------------------------
    */
    Route::post('/journal/upload', [JournalMediaController::class, 'upload']);
    Route::get('/itineraries/{id}/journal', [JournalMediaController::class, 'getByItinerary']);
    Route::post('/check-ins', [CheckInController::class, 'store']);
    /*
    |--------------------------------------------------------------------------
    | Wishlist Endpoints (Authenticated)
    |--------------------------------------------------------------------------
    */
    Route::get('/wishlists', [WishlistController::class, 'index']);
    Route::post('/wishlists/toggle', [WishlistController::class, 'toggle']);
    Route::delete('/wishlists/{destinationId}', [WishlistController::class, 'destroy']);

    /*
    |--------------------------------------------------------------------------
    | Notification Endpoints (Authenticated)
    |--------------------------------------------------------------------------
    */
    Route::get('/notifications', [NotificationController::class, 'index']);
    Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount']);
    Route::patch('/notifications/{id}/read', [NotificationController::class, 'markAsRead']);
    Route::post('/notifications/read-all', [NotificationController::class, 'markAllAsRead']);

    /*
    |--------------------------------------------------------------------------
    | User Feedback & Community Suggestions Endpoints (Authenticated)
    |--------------------------------------------------------------------------
    */
    Route::post('/feedbacks', [FeedbackController::class, 'store']);
    Route::get('/feedbacks/my', [FeedbackController::class, 'myFeedbacks']);

    /*
    |--------------------------------------------------------------------------
    | POI Submissions & Admin Moderation Endpoints (Authenticated)
    |--------------------------------------------------------------------------
    */
    Route::post('/submissions', [PoiSubmissionController::class, 'store']);

    Route::middleware('admin')->group(function () {
        Route::get('/admin/metrics', [AdminDashboardController::class, 'metrics']);
        Route::get('/admin/behavior-logs', [AdminDashboardController::class, 'behaviorLogs']);
        Route::get('/admin/destinations-map', [AdminDashboardController::class, 'mapDistribution']);
        Route::get('/admin/report-export', [AdminDashboardController::class, 'exportReport']);
        Route::get('/admin/feedbacks', [AdminDashboardController::class, 'feedbacks']);
        Route::post('/admin/feedbacks/{id}/reply', [AdminDashboardController::class, 'replyFeedback']);
        Route::patch('/admin/feedbacks/{id}/status', [AdminDashboardController::class, 'updateFeedbackStatus']);
        Route::delete('/admin/feedbacks/{id}', [AdminDashboardController::class, 'destroyFeedback']);
        Route::get('/admin/submissions', [PoiSubmissionController::class, 'index']);
        Route::post('/admin/submissions/{id}/approve', [PoiSubmissionController::class, 'approve']);
        Route::post('/admin/submissions/{id}/reject', [PoiSubmissionController::class, 'reject']);
        Route::get('/admin/destinations', [DestinationController::class, 'adminIndex']);
        Route::post('/admin/destinations', [DestinationController::class, 'store']);
        Route::post('/admin/destinations/{id}', [DestinationController::class, 'adminUpdate']);
        Route::put('/admin/destinations/{id}', [DestinationController::class, 'adminUpdate']);
        Route::delete('/admin/destinations/{id}', [DestinationController::class, 'adminDestroy']);
        Route::get('/admin/users', [AdminUserController::class, 'index']);
        Route::patch('/admin/users/{id}/toggle-block', [AdminUserController::class, 'toggleBlock']);
        Route::patch('/admin/users/{id}/role', [AdminUserController::class, 'updateRole']);
        Route::get('/admin/media', [AdminMediaController::class, 'index']);
        Route::delete('/admin/media/{id}', [AdminMediaController::class, 'destroy']);
        Route::get('/admin/settings/gps', [SystemSettingController::class, 'getGpsPolicy']);
        Route::put('/admin/settings/gps', [SystemSettingController::class, 'updateGpsPolicy']);
    });
});

// Direct fallback routes for development or token recovery
Route::get('/admin/metrics-public', [AdminDashboardController::class, 'metrics']);
Route::get('/admin/behavior-logs-public', [AdminDashboardController::class, 'behaviorLogs']);
Route::get('/admin/destinations-map-public', [AdminDashboardController::class, 'mapDistribution']);
Route::get('/admin/report-export-public', [AdminDashboardController::class, 'exportReport']);
Route::get('/admin/feedbacks-public', [AdminDashboardController::class, 'feedbacks']);
Route::post('/admin/feedbacks-public/{id}/reply', [AdminDashboardController::class, 'replyFeedback']);
Route::patch('/admin/feedbacks-public/{id}/status', [AdminDashboardController::class, 'updateFeedbackStatus']);
Route::delete('/admin/feedbacks-public/{id}', [AdminDashboardController::class, 'destroyFeedback']);
Route::post('/feedbacks-public', [FeedbackController::class, 'store']);
Route::get('/admin/destinations-public', [DestinationController::class, 'adminIndex']);
Route::post('/admin/destinations-public', [DestinationController::class, 'store']);
Route::post('/admin/destinations-public/{id}', [DestinationController::class, 'adminUpdate']);
Route::put('/admin/destinations-public/{id}', [DestinationController::class, 'adminUpdate']);
Route::delete('/admin/destinations-public/{id}', [DestinationController::class, 'adminDestroy']);
Route::get('/admin/users-public', [AdminUserController::class, 'index']);
Route::patch('/admin/users-public/{id}/toggle-block', [AdminUserController::class, 'toggleBlock']);
Route::get('/admin/media-public', [AdminMediaController::class, 'index']);
Route::delete('/admin/media-public/{id}', [AdminMediaController::class, 'destroy']);
Route::get('/itineraries-public', [ItineraryController::class, 'index']);
Route::post('/itineraries-public', [ItineraryController::class, 'store']);
Route::get('/itineraries-public/reminders/check', [ItineraryController::class, 'checkReminders']);
Route::post('/itineraries-public/reminders/check', [ItineraryController::class, 'checkReminders']);
Route::post('/itineraries-public/{id}/complete', [ItineraryController::class, 'complete']);
Route::patch('/itineraries-public/{id}/complete', [ItineraryController::class, 'complete']);
Route::put('/itineraries-public/{id}', [ItineraryController::class, 'update']);
Route::delete('/itineraries-public/{id}', [ItineraryController::class, 'destroy']);
Route::get('/itineraries-public/{id}/journal', [JournalMediaController::class, 'getByItinerary']);
Route::get('/wishlists-public', [WishlistController::class, 'index']);
Route::post('/wishlists-public/toggle', [WishlistController::class, 'toggle']);
Route::delete('/wishlists-public/{destinationId}', [WishlistController::class, 'destroy']);

Route::get('/notifications-public', [NotificationController::class, 'index']);
Route::get('/notifications-public/unread-count', [NotificationController::class, 'unreadCount']);
Route::patch('/notifications-public/{id}/read', [NotificationController::class, 'markAsRead']);
Route::post('/notifications-public/read-all', [NotificationController::class, 'markAllAsRead']);
Route::post('/submissions-public', [PoiSubmissionController::class, 'store']);
Route::get('/admin/submissions-public', [PoiSubmissionController::class, 'index']);
Route::post('/admin/submissions-public/{id}/approve', [PoiSubmissionController::class, 'approve']);
Route::post('/admin/submissions-public/{id}/reject', [PoiSubmissionController::class, 'reject']);
Route::put('/admin/settings/gps-public', [SystemSettingController::class, 'updateGpsPolicy']);
