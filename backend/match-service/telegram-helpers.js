const { TypedValues, TypedData } = require('ydb-sdk');
const jwt = require('jsonwebtoken');

// Service Account Key for WebSocket IAM auth
const SERVICE_ACCOUNT_KEY = {
    id: process.env.SA_ID,
    service_account_id: process.env.SA_SERVICE_ACCOUNT_ID,
    private_key: process.env.SA_PRIVATE_KEY
};

let cachedIAMToken = null;
let tokenExpiry = null;

// --- IAM Token Logic (for WebSocket API Gateway) ---
async function getIAMToken() {
    if (cachedIAMToken && tokenExpiry && Date.now() < tokenExpiry) {
        return cachedIAMToken;
    }

    try {
        console.log('[IAM] Refreshing token...');
        const now = Math.floor(Date.now() / 1000);
        const privateKey = SERVICE_ACCOUNT_KEY.private_key
            ? SERVICE_ACCOUNT_KEY.private_key.replace(/\\n/g, '\n')
            : '';

        if (!privateKey) {
            console.error('[IAM] Private key is missing');
            return null;
        }

        const payload = {
            aud: 'https://iam.api.cloud.yandex.net/iam/v1/tokens',
            iss: SERVICE_ACCOUNT_KEY.service_account_id,
            iat: now,
            exp: now + 3600
        };

        const jwtToken = jwt.sign(payload, privateKey, {
            algorithm: 'PS256',
            keyid: SERVICE_ACCOUNT_KEY.id
        });

        const response = await fetch('https://iam.api.cloud.yandex.net/iam/v1/tokens', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jwt: jwtToken })
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`IAM API error: ${error}`);
        }

        const data = await response.json();
        cachedIAMToken = data.iamToken;
        tokenExpiry = Date.now() + (11 * 60 * 60 * 1000); // 11 hours

        console.log('[IAM] Token refreshed successfully');
        return cachedIAMToken;
    } catch (error) {
        console.error('[IAM] Failed to refresh token:', error);
        return null;
    }
}

// --- WebSocket Sending ---
async function sendToConnection(driver, connectionId, data) {
    const url = `https://apigateway-connections.api.cloud.yandex.net/apigateways/websocket/v1/connections/${connectionId}:send`;

    try {
        const iamToken = await getIAMToken();
        if (!iamToken) return false;

        const messageString = JSON.stringify(data);
        const base64Data = Buffer.from(messageString, 'utf-8').toString('base64');

        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${iamToken}`
            },
            body: JSON.stringify({ data: base64Data })
        });

        if (!response.ok) {
            console.log(`[sendToConnection] Failed to send to ${connectionId}: status ${response.status}`);
            return false;
        }

        return true;
    } catch (error) {
        console.error('[sendToConnection] Error:', error.message);
        return false;
    }
}

// --- DB Helpers ---
async function getConnectionIds(driver, userId) {
    let connectionIds = [];
    await driver.tableClient.withSession(async (session) => {
        const query = `
            DECLARE $userId AS Utf8;
            SELECT connection_id FROM socket_connections WHERE user_id = $userId;
        `;
        const { resultSets } = await session.executeQuery(query, {
            '$userId': TypedValues.utf8(userId)
        });
        const rows = TypedData.createNativeObjects(resultSets[0]);
        connectionIds = rows.map(r => r.connection_id);
    });
    return connectionIds;
}

async function isUserOnline(driver, userId) {
    const ids = await getConnectionIds(driver, userId);
    return ids.length > 0;
}

// --- Notification: Like (WebSocket only) ---
async function sendLikeNotification(driver, likedUserId) {
    try {
        const connectionIds = await getConnectionIds(driver, likedUserId);
        if (connectionIds.length > 0) {
            const event = { type: 'newLike' };
            await Promise.all(connectionIds.map(connId => sendToConnection(driver, connId, event)));
            console.log(`[Notification] WS like event sent to ${likedUserId}`);
        } else {
            console.log(`[Notification] User ${likedUserId} is offline, skipping like notification`);
        }
    } catch (error) {
        console.error('[Notification] Error sending like notification:', error);
    }
}

// --- Notification: Match (WebSocket only) ---
async function sendMatchNotifications(driver, user1Id, user2Id) {
    try {
        const notifyOne = async (userId, partnerName) => {
            const connectionIds = await getConnectionIds(driver, userId);
            if (connectionIds.length > 0) {
                const event = { type: 'newMatch', partner: { name: partnerName } };
                await Promise.all(connectionIds.map(connId => sendToConnection(driver, connId, event)));
                console.log(`[Notification] WS match event sent to ${userId}`);
            } else {
                console.log(`[Notification] User ${userId} is offline, skipping match notification`);
            }
        };

        // Fetch names for display
        let user1Name = 'Someone', user2Name = 'Someone';
        await driver.tableClient.withSession(async (session) => {
            const query = `
                DECLARE $id1 AS Utf8;
                DECLARE $id2 AS Utf8;
                SELECT id, name FROM users WHERE id = $id1 OR id = $id2;
            `;
            const { resultSets } = await session.executeQuery(query, {
                '$id1': TypedValues.utf8(user1Id),
                '$id2': TypedValues.utf8(user2Id)
            });
            const rows = TypedData.createNativeObjects(resultSets[0]);
            for (const r of rows) {
                if (r.id === user1Id) user1Name = r.name;
                if (r.id === user2Id) user2Name = r.name;
            }
        });

        await Promise.all([
            notifyOne(user1Id, user2Name),
            notifyOne(user2Id, user1Name)
        ]);
    } catch (error) {
        console.error('[Notification] Error sending match notifications:', error);
    }
}

module.exports = {
    sendLikeNotification,
    sendMatchNotifications,
    isUserOnline,
    getConnectionIds
};
