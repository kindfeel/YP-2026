# VidTube

Адаптивная платформа видеохостинга на Node.js, Express и PostgreSQL.

## Возможности
- Регистрация и вход по email/паролю (bcrypt), сессии в PostgreSQL.
- Подготовленные маршруты Google OAuth (нужно добавить OAuth Client ID/Secret).
- Главная лента, поиск по названию/описанию/автору, категории и сортировка.
- Загрузка видео MP4/WebM/OGG (до 500 МБ), хранение файла локально и метаданных в PostgreSQL.
- Просмотр видео, выбор доступного варианта качества (если URL вариантов добавлен в БД).
- Комментарии, удаление своих комментариев, лайки/дизлайки, подписки.
- Профиль, редактирование, удаление своих видео и аккаунта.
- Админ-панель: поиск пользователей, просмотр информации, удаление пользователей.
- CSRF-защита для изменяющих запросов, rate limit, Helmet, валидация длины полей.

## Запуск

Требования: Node.js 18+, PostgreSQL 13+.

1. Создай базу данных:
   ```sql
   CREATE DATABASE vidtube;
   ```
2. В `db.js` укажи `host`, `port`, `database`, `user` и `password` PostgreSQL. Файл `.env` не используется.
3. Выполни `schema.sql` внутри базы `vidtube` через pgAdmin или psql.
4. Установи зависимости:
   ```bash
   npm install
   ```
5. Запусти сервер:
   ```bash
   npm start
   ```
6. Открой `http://localhost:3000`.

## Первый администратор

Сначала зарегистрируй обычный аккаунт через сайт, затем назначь ему роль администратора через pgAdmin:

```sql
UPDATE users SET role = 'admin' WHERE email = 'your-email@example.com';
```

Выйди и войди снова, чтобы сессия получила новую роль. Админ-панель: `http://localhost:3000/admin.html`.

## Google OAuth

1. Создай OAuth 2.0 Client ID в Google Cloud Console.
2. Добавь Authorized redirect URI: `http://localhost:3000/auth/google/callback`.
3. В `server.js` замени `PASTE_GOOGLE_CLIENT_ID_HERE` и `PASTE_GOOGLE_CLIENT_SECRET_HERE` на свои значения.
4. Для публикации используй HTTPS и настрой callback URL на свой домен.

Без реальных ключей кнопка Google покажет, что OAuth не настроен. Ключи не следует публиковать в открытом репозитории.

## Важные замечания перед production

- Замени `secret` сессии в `server.js` на длинное случайное значение и используй HTTPS.
- Для production используй отдельное хранилище видео (S3-совместимое/объектное) и CDN. Сейчас файлы хранятся в `uploads/videos`.
- Для настоящего переключения качества нужны заранее подготовленные версии видео 480p/720p/1080p. В этой версии selector переключает на соответствующий URL, если он заполнен; автоматическое транскодирование не реализовано.
- Для больших файлов стоит вынести обработку в фоновые задачи и добавить проверку реального содержимого файлов, антивирусную проверку и квоты.
- Сессионная таблица `user_sessions` создаётся библиотекой `connect-pg-simple`.
- `csrf-sync` защищает изменяющие запросы токеном, который frontend получает с `/api/csrf-token`.
- Ограничение запросов — базовая защита; перед публичным запуском настрой лимиты и мониторинг под реальную нагрузку.

## Структура
```
vidtube/
├── db.js
├── server.js
├── schema.sql
├── package.json
├── README.md
├── uploads/
│   ├── videos/
│   ├── avatars/
│   └── thumbnails/
└── public/
    ├── index.html
    ├── watch.html
    ├── login.html
    ├── register.html
    ├── profile.html
    ├── admin.html
    ├── css/style.css
    └── js/
        ├── common.js
        ├── home.js
        ├── watch.js
        ├── auth.js
        ├── profile.js
        └── admin.js
```
