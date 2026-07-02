const { getDriver } = require('./db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { TypedValues, TypedData } = require('ydb-sdk');

// Secret for JWT
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-key-change-me';

module.exports.handler = async function (event, context) {
    console.log('[DEBUG] Full event:', JSON.stringify(event));
    console.log('[DEBUG] path:', event.path);
    console.log('[DEBUG] url:', event.url);
    console.log('[DEBUG] httpMethod:', event.httpMethod);

    const httpMethod = event.httpMethod;
    const path = event.path || event.url?.split('?')[0] || '';
    const body = event.body;
    const headers = event.headers || {};
    console.log('[handler] auth-service loaded');

    let driver;
    try {
        driver = await getDriver();
    } catch (dbError) {
        console.error('DB Connection Failed:', dbError);
        return {
            statusCode: 500,
            body: JSON.stringify({ error: 'DB Connection Failed: ' + dbError.message })
        };
    }

    const responseHeaders = {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS, DELETE',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
    };

    if (httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers: responseHeaders };
    }

    try {
        if (path === '/register' && httpMethod === 'POST') {
            return await register(driver, JSON.parse(body || '{}'), responseHeaders);
        } else if (path === '/login' && httpMethod === 'POST') {
            return await login(driver, JSON.parse(body || '{}'), responseHeaders);
        } else if (path === '/reset-password' && httpMethod === 'POST') {
            return await resetPassword(driver, JSON.parse(body || '{}'), responseHeaders);
        } else if (path === '/me' && httpMethod === 'GET') {
            return await me(driver, headers, responseHeaders);
        } else if (path === '/me' && httpMethod === 'DELETE') {
            return await deleteAccount(driver, headers, responseHeaders);
        } else if (path === '/profile' && httpMethod === 'POST') {
            return await updateProfile(driver, headers, JSON.parse(body), responseHeaders);
        } else {
            return {
                statusCode: 404,
                headers: responseHeaders,
                body: JSON.stringify({ error: 'Not found' })
            };
        }
    } catch (e) {
        console.error(e);
        return {
            statusCode: 500,
            headers: responseHeaders,
            body: JSON.stringify({ error: e.message })
        };
    }
};

// ─── Register ────────────────────────────────────────────────────────────────
async function register(driver, data, headers) {
    const { email, password, name } = data;

    if (!email || !password || !name) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Заполните все поля' }) };
    }
    if (password.length < 6) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Пароль — минимум 6 символов' }) };
    }

    let existingUser = null;
    await driver.tableClient.withSession(async (session) => {
        const query = `
            DECLARE $email AS Utf8;
            SELECT id FROM users WHERE email = $email LIMIT 1;
        `;
        const { resultSets } = await session.executeQuery(query, {
            '$email': TypedValues.utf8(email.toLowerCase())
        });
        const rows = decodeYdbResults(resultSets[0]);
        if (rows.length > 0) existingUser = rows[0];
    });

    if (existingUser) {
        return { statusCode: 409, headers, body: JSON.stringify({ error: 'Пользователь с таким email уже существует' }) };
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userId = crypto.randomUUID();

    let newUser = null;
    await driver.tableClient.withSession(async (session) => {
        const insertQuery = `
            DECLARE $id AS Utf8;
            DECLARE $email AS Utf8;
            DECLARE $password_hash AS Utf8;
            DECLARE $name AS Utf8;
            DECLARE $age AS Uint32;
            DECLARE $created_at AS Datetime;
            DECLARE $last_login AS Timestamp;

            INSERT INTO users (id, email, password_hash, name, age, created_at, last_login)
            VALUES ($id, $email, $password_hash, $name, $age, $created_at, $last_login);
        `;
        await session.executeQuery(insertQuery, {
            '$id': TypedValues.utf8(userId),
            '$email': TypedValues.utf8(email.toLowerCase()),
            '$password_hash': TypedValues.utf8(passwordHash),
            '$name': TypedValues.utf8(name),
            '$age': TypedValues.uint32(18),
            '$created_at': TypedValues.datetime(new Date()),
            '$last_login': TypedValues.timestamp(new Date())
        }, { commitTx: true, beginTx: { serializableReadWrite: {} } });

        const fetchQuery = `
            DECLARE $id AS Utf8;
            SELECT * FROM users WHERE id = $id LIMIT 1;
        `;
        const { resultSets } = await session.executeQuery(fetchQuery, {
            '$id': TypedValues.utf8(userId)
        });
        const rows = decodeYdbResults(resultSets[0]);
        if (rows.length > 0) newUser = rows[0];
    });

    const token = jwt.sign({ uid: userId, email: email.toLowerCase() }, JWT_SECRET, { expiresIn: '30d' });

    console.log('[register] New user created:', userId);
    return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
            token,
            user: buildUserResponse(newUser || { id: userId, email: email.toLowerCase(), name })
        })
    };
}

// ─── Login ────────────────────────────────────────────────────────────────────
async function login(driver, data, headers) {
    const { email, password } = data;

    if (!email || !password) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Введите email и пароль' }) };
    }

    let user = null;
    await driver.tableClient.withSession(async (session) => {
        const query = `
            DECLARE $email AS Utf8;
            SELECT * FROM users WHERE email = $email LIMIT 1;
        `;
        const { resultSets } = await session.executeQuery(query, {
            '$email': TypedValues.utf8(email.toLowerCase())
        });
        const rows = decodeYdbResults(resultSets[0]);
        if (rows.length > 0) user = rows[0];
    });

    if (!user) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Неверный email или пароль' }) };
    }

    if (user.is_banned) {
        return {
            statusCode: 403,
            headers,
            body: JSON.stringify({ error: 'Аккаунт заблокирован', isBanned: true, reason: user.ban_reason })
        };
    }

    const passwordValid = await bcrypt.compare(password, user.password_hash);
    if (!passwordValid) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Неверный email или пароль' }) };
    }

    // Update last_login
    await driver.tableClient.withSession(async (session) => {
        const query = `
            DECLARE $id AS Utf8;
            DECLARE $last_login AS Timestamp;
            UPDATE users SET last_login = $last_login WHERE id = $id;
        `;
        await session.executeQuery(query, {
            '$id': TypedValues.utf8(user.id),
            '$last_login': TypedValues.timestamp(new Date())
        }, { commitTx: true, beginTx: { serializableReadWrite: {} } });
    });

    const token = jwt.sign({ uid: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });

    console.log('[login] User logged in:', user.id);
    return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ token, user: buildUserResponse(user) })
    };
}

// ─── Reset Password ───────────────────────────────────────────────────────────
async function resetPassword(driver, data, headers) {
    const { email } = data;
    if (!email) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Введите email' }) };
    }
    console.log('[resetPassword] Reset requested for:', email);
    return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ success: true, message: 'Если аккаунт существует, письмо отправлено' })
    };
}

// ─── Helper: build user response object ──────────────────────────────────────
function buildUserResponse(user) {
    const tryParse = (val) => {
        if (!val) return [];
        if (Array.isArray(val)) return val;
        try { return JSON.parse(val); } catch (e) { return []; }
    };
    return {
        uid: user.id,
        email: user.email,
        displayName: user.name,
        name: user.name,
        age: user.age,
        gender: user.gender,
        ethnicity: user.ethnicity,
        religions: tryParse(user.religion),
        zodiac: user.zodiac,
        about: user.about,
        bio: user.about,
        job: user.job,
        interests: tryParse(user.interests),
        photos: tryParse(user.photos),
        macroGroups: tryParse(user.macro_groups),
        profile_completed: user.profile_completed,
        culturePride: user.culture_pride,
        loveLanguage: user.love_language,
        familyMemory: user.family_memory,
        stereotypeTrue: user.stereotype_true,
        stereotypeFalse: user.stereotype_false,
        isVisible: user.is_visible !== undefined ? user.is_visible : true,
        latitude: user.latitude,
        longitude: user.longitude,
        city: user.city,
        socialTelegram: user.social_telegram,
        socialVk: user.social_vk,
        socialInstagram: user.social_instagram,
        events: tryParse(user.events),
        is_admin: user.is_admin
    };
}

// Helper to decode YDB results safely
function decodeYdbResults(resultSet) {
    if (!resultSet) return [];
    try {
        if (TypedData && typeof TypedData.createNativeObjects === 'function') {
            const result = TypedData.createNativeObjects(resultSet);
            return result;
        }
        if (TypedData && typeof TypedData.decodeResultSet === 'function') {
            return TypedData.decodeResultSet(resultSet);
        }
        console.error('[decodeYdbResults] No TypedData methods available');
        return [];
    } catch (e) {
        console.error('[decodeYdbResults] Error:', e);
        return [];
    }
}

async function updateProfile(driver, requestHeaders, data, headers) {
    const authHeader = requestHeaders['Authorization'] || requestHeaders['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'No token provided' }) };
    }
    const token = authHeader.split(' ')[1];
    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET);
    } catch (e) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Invalid token' }) };
    }
    const id = decoded.uid;

    const allowedFields = {
        'name': 'utf8',
        'age': 'uint32',
        'gender': 'utf8',
        'ethnicity': 'utf8',
        'religion': 'utf8',
        'zodiac': 'utf8',
        'about': 'utf8',
        'job': 'utf8',
        'interests': 'utf8',
        'photos': 'utf8',
        'macro_groups': 'utf8',
        'profile_completed': 'uint32',
        'culture_pride': 'utf8',
        'love_language': 'utf8',
        'family_memory': 'utf8',
        'stereotype_true': 'utf8',
        'stereotype_false': 'utf8',
        'is_visible': 'bool',
        'latitude': 'double',
        'longitude': 'double',
        'city': 'utf8',
        'social_telegram': 'utf8',
        'social_vk': 'utf8',
        'social_instagram': 'utf8'
    };

    const updates = [];
    const params = { '$id': TypedValues.utf8(id) };

    const jsonFields = ['interests', 'photos', 'macro_groups', 'religion'];
    const fieldMapping = {
        'bio': 'about',
        'religions': 'religion',
        'macroGroups': 'macro_groups',
        'culturePride': 'culture_pride',
        'loveLanguage': 'love_language',
        'familyMemory': 'family_memory',
        'stereotypeTrue': 'stereotype_true',
        'stereotypeFalse': 'stereotype_false',
        'isVisible': 'is_visible',
        'latitude': 'latitude',
        'longitude': 'longitude',
        'city': 'city',
        'socialTelegram': 'social_telegram',
        'socialVk': 'social_vk',
        'socialInstagram': 'social_instagram'
    };

    for (const [key, type] of Object.entries(allowedFields)) {
        let incomingValue = data[key];

        if (incomingValue === undefined) {
            for (const [frontendKey, backendKey] of Object.entries(fieldMapping)) {
                if (backendKey === key) {
                    incomingValue = data[frontendKey];
                    break;
                }
            }
        }

        if (incomingValue !== undefined) {
            updates.push(`${key} = $${key}`);
            if (type === 'uint32') {
                params[`$${key}`] = TypedValues.uint32(parseInt(incomingValue) || 0);
            } else if (type === 'bool') {
                params[`$${key}`] = TypedValues.bool(Boolean(incomingValue));
            } else if (type === 'double') {
                params[`$${key}`] = TypedValues.double(parseFloat(incomingValue) || 0);
            } else if (jsonFields.includes(key)) {
                const value = typeof incomingValue === 'string' ? incomingValue : JSON.stringify(incomingValue);
                params[`$${key}`] = TypedValues.utf8(value);
            } else {
                params[`$${key}`] = TypedValues.utf8(String(incomingValue));
            }
        }
    }

    if (updates.length === 0) {
        return { statusCode: 200, headers, body: JSON.stringify({ message: 'No updates' }) };
    }

    updates.push(`updated_at = $updated_at`);
    params['$updated_at'] = TypedValues.datetime(new Date());

    await driver.tableClient.withSession(async (session) => {
        const query = `
            DECLARE $id AS Utf8;
            ${Object.keys(params).filter(k => k !== '$id').map(k => `DECLARE ${k} AS ${k === '$updated_at' ? 'Datetime' : allowedFields[k.substring(1)] === 'uint32' ? 'Uint32' : allowedFields[k.substring(1)] === 'bool' ? 'Bool' : allowedFields[k.substring(1)] === 'double' ? 'Double' : 'Utf8'};`).join('\n')}
            
            UPDATE users SET ${updates.join(', ')} WHERE id = $id;
        `;
        try {
            await session.executeQuery(query, params, { commitTx: true, beginTx: { serializableReadWrite: {} } });
            console.log('[updateProfile] Query executed successfully');
        } catch (err) {
            console.error('[updateProfile] Execution failed:', err);
            throw err;
        }
    });

    return { statusCode: 200, headers, body: JSON.stringify({ success: true }) };
}

async function deleteAccount(driver, requestHeaders, headers) {
    const authHeader = requestHeaders['Authorization'] || requestHeaders['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'No token provided' }) };
    }
    const token = authHeader.split(' ')[1];
    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET);
    } catch (e) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Invalid token' }) };
    }
    const id = decoded.uid;

    await driver.tableClient.withSession(async (session) => {
        try {
            const query = `
                DECLARE $id AS Utf8;
                
                DELETE FROM likes WHERE from_user_id = $id OR to_user_id = $id;
                DELETE FROM dislikes WHERE from_user_id = $id OR to_user_id = $id;
                DELETE FROM matches WHERE user1_id = $id OR user2_id = $id;
                DELETE FROM blocked_users WHERE blocker_id = $id OR blocked_id = $id;
                DELETE FROM messages WHERE sender_id = $id;
                DELETE FROM chats WHERE user1_id = $id OR user2_id = $id;
                DELETE FROM socket_connections WHERE user_id = $id;
                DELETE FROM users WHERE id = $id;
            `;
            await session.executeQuery(query, {
                '$id': TypedValues.utf8(id)
            }, { commitTx: true, beginTx: { serializableReadWrite: {} } });
            console.log('[deleteAccount] User deleted successfully:', id);
        } catch (err) {
            console.error('[deleteAccount] Execution failed:', err);
            throw err;
        }
    });

    return { statusCode: 200, headers, body: JSON.stringify({ success: true }) };
}

async function me(driver, requestHeaders, headers) {
    const authHeader = requestHeaders['Authorization'] || requestHeaders['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'No token provided' }) };
    }

    const token = authHeader.split(' ')[1];

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const id = decoded.uid;

        let user = null;
        await driver.tableClient.withSession(async (session) => {
            const query = `
                DECLARE $id AS Utf8;
                SELECT * FROM users WHERE id = $id LIMIT 1;
            `;
            const { resultSets } = await session.executeQuery(query, {
                '$id': TypedValues.utf8(id)
            });
            const rows = decodeYdbResults(resultSets[0]);
            if (rows.length > 0) {
                user = rows[0];
            }
        });

        if (user && user.is_banned) {
            return {
                statusCode: 403,
                headers,
                body: JSON.stringify({
                    error: 'Account banned',
                    isBanned: true,
                    reason: user.ban_reason
                })
            };
        }

        if (!user) {
            return { statusCode: 404, headers, body: JSON.stringify({ error: 'User not found' }) };
        }

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ user: buildUserResponse(user) })
        };
    } catch (e) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Invalid token' }) };
    }
}
