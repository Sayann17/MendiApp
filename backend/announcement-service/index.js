// Announcement service — Telegram support removed.
// This service previously sent broadcast messages via Telegram Bot API.
// TODO: Implement push notifications via FCM (Firebase Cloud Messaging) for mobile app.

module.exports.handler = async function (event, context) {
    console.log('Announcement service called — no push backend configured yet.');
    return {
        statusCode: 200,
        body: JSON.stringify({
            status: 'not_implemented',
            message: 'Push notification backend (FCM/APNs) not yet configured.'
        })
    };
};
