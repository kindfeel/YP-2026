
const pool = require('../db');

// Подготовка таблицы истории просмотров
const historyStorageReady = pool.query(`
    CREATE TABLE IF NOT EXISTS watch_history (
        user_id INTEGER NOT NULL
            REFERENCES users(id) ON DELETE CASCADE,

        video_id INTEGER NOT NULL
            REFERENCES videos(id) ON DELETE CASCADE,

        progress_seconds DOUBLE PRECISION
            NOT NULL DEFAULT 0
            CHECK (progress_seconds >= 0),

        last_watched_at TIMESTAMP
            NOT NULL DEFAULT CURRENT_TIMESTAMP,

        PRIMARY KEY (user_id, video_id)
    )
`)
.then(() => {
    return pool.query(`
        CREATE INDEX IF NOT EXISTS
        idx_watch_history_user_watched
        ON watch_history(user_id, last_watched_at DESC)
    `);
})
.then(() => {
    console.log('Таблица истории просмотров готова.');
    return true;
})
.catch((error) => {
    console.error(
        'Не удалось подготовить таблицу истории просмотров:',
        error
    );

    return false;
});

module.exports = historyStorageReady;
