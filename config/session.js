
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const pool = require('../db');

function sessionMiddleware(app) {
    app.use(session({
        store: new PgSession({
            pool,
            tableName: 'user_sessions',
            createTableIfMissing: true
        }),

        name: 'connect.sid',

        secret: process.env.SESSION_SECRET || 'default_secret',

        resave: false,
        saveUninitialized: false,

        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 24 * 60 * 60 * 1000
        }
    }));
}

module.exports = sessionMiddleware;
