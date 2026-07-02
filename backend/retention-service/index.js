const { Driver, getCredentialsFromEnv, TypedValues, TypedData } = require('ydb-sdk');

const YDB_ENDPOINT = process.env.YDB_ENDPOINT;
const YDB_DATABASE = process.env.YDB_DATABASE;

async function handler(event, context) {
    console.log('Starting retention check at', new Date().toISOString());

    const driver = new Driver({
        endpoint: YDB_ENDPOINT,
        database: YDB_DATABASE,
        authService: getCredentialsFromEnv(),
    });

    try {
        if (!await driver.ready(10000)) {
            throw new Error('Driver not ready!');
        }
        console.log('Driver connected.');

        await driver.tableClient.withSession(async (session) => {
            const now = new Date();
            const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

            // 1. Inactive Users (Last login > 7 days ago) — log only, no push
            const queryInactive = `
                DECLARE $seven_days_ago AS Timestamp;
                
                SELECT id, name 
                FROM users 
                WHERE last_login < $seven_days_ago
                AND (last_notified_at IS NULL OR last_notified_at < $seven_days_ago);
            `;

            const { resultSets: inactiveSets } = await session.executeQuery(queryInactive, {
                '$seven_days_ago': TypedValues.timestamp(sevenDaysAgo)
            });

            const inactiveUsers = TypedData.createNativeObjects(inactiveSets[0]);
            console.log(`Found ${inactiveUsers.length} inactive users (7+ days).`);

            // 2. Incomplete Onboarding (Created > 24h ago, profile not completed)
            const queryIncomplete = `
                DECLARE $twenty_four_hours_ago AS Timestamp; 
                
                SELECT id, name 
                FROM users 
                WHERE created_at < $twenty_four_hours_ago 
                AND (profile_completed = 0 OR profile_completed IS NULL)
                AND last_notified_at IS NULL;
            `;

            const { resultSets: incompleteSets } = await session.executeQuery(queryIncomplete, {
                '$twenty_four_hours_ago': TypedValues.timestamp(twentyFourHoursAgo)
            });

            const incompleteUsers = TypedData.createNativeObjects(incompleteSets[0]);
            console.log(`Found ${incompleteUsers.length} users with incomplete profile.`);

            // TODO: Integrate push notifications (FCM/APNs) for mobile app
            // For now, just log the users who should be notified
        });

    } catch (err) {
        console.error('Retention check FAILED:', err);
        return { statusCode: 500, body: err.message };
    } finally {
        await driver.destroy();
    }

    console.log('Retention check completed successfully.');
    return {
        statusCode: 200,
        body: 'Retention check completed',
    };
}

module.exports.handler = handler;
