
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Основная папка загрузок
const uploadRoot = path.join(__dirname, '..', 'uploads');

// Создаём папки, если их ещё нет
for (const folder of ['videos', 'avatars', 'thumbnails']) {
    fs.mkdirSync(path.join(uploadRoot, folder), {
        recursive: true
    });
}

// Генерация уникального имени файла
function generateFilename(file) {
    return `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase()}`;
}

// Хранилище видео и превью
const videoStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const folder = file.fieldname === 'thumbnail'
            ? 'thumbnails'
            : 'videos';

        cb(null, path.join(uploadRoot, folder));
    },

    filename: (req, file, cb) => {
        cb(null, generateFilename(file));
    }
});

// Загрузка видео и превью
const videoUpload = multer({
    storage: videoStorage,

    limits: {
        fileSize: 1024 * 1024 * 500
    },

    fileFilter: (req, file, cb) => {
        // Проверка превью
        if (file.fieldname === 'thumbnail') {
            if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
                return cb(new Error('Превью должно быть JPG, PNG или WEBP.'));
            }

            return cb(null, true);
        }

        // Проверка видео
        if (!['video/mp4', 'video/webm', 'video/ogg'].includes(file.mimetype)) {
            return cb(new Error('Разрешены только MP4, WebM и OGG.'));
        }

        cb(null, true);
    }
});

// Хранилище аватаров
const avatarStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, path.join(uploadRoot, 'avatars'));
    },

    filename: (req, file, cb) => {
        cb(null, generateFilename(file));
    }
});

// Загрузка аватаров
const avatarUpload = multer({
    storage: avatarStorage,

    limits: {
        fileSize: 1024 * 1024 * 10
    },

    fileFilter: (req, file, cb) => {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)) {
            return cb(new Error('Разрешены только JPG, PNG, WEBP или GIF.'));
        }

        cb(null, true);
    }
});

module.exports = {
    uploadRoot,
    videoUpload,
    avatarUpload
};
