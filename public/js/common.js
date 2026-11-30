let csrfToken = '';

async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };

    if (options.body && !(options.body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
    }

    if (options.method && !['GET', 'HEAD'].includes(options.method.toUpperCase())) {
        headers['X-CSRF-Token'] = csrfToken;
    }

    const response = await fetch(url, {
        credentials: 'same-origin',
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        const error = new Error(data.error || 'Произошла ошибка запроса.');
        error.code = data.code;
        throw error;
    }

    return data;
}

function setActiveSidebarLink() {
    const currentPath = window.location.pathname;
    const currentHash = window.location.hash;

    const sidebarLinks = document.querySelectorAll('.sidebar .side-link');

    // Считаем / и /index.html одной главной страницей
    function normalizePath(path) {
        if (path === '/' || path === '/index.html') {
            return '/';
        }

        return path.replace(/\/+$/, '');
    }

    sidebarLinks.forEach(link => {
        const linkUrl = new URL(link.href, window.location.origin);

        const linkPath = normalizePath(linkUrl.pathname);
        const pagePath = normalizePath(currentPath);
        const linkHash = linkUrl.hash;

        let isActive = false;

        if (linkHash) {
            // Ссылка на раздел внутри страницы
            isActive = (
                linkPath === pagePath &&
                linkHash === currentHash
            );
        } else {
            // Ссылка на отдельную страницу
            isActive = (
                linkPath === pagePath &&
                !currentHash
            );
        }

        link.classList.toggle('active', isActive);
    });
}


// Инициализация шапки сайта
function avatarMarkup(username, avatarUrl) {
    const initial = escapeHTML((username || 'U').slice(0, 1).toUpperCase());
    const image = avatarUrl
        ? `<img class="avatar-image" src="${escapeHTML(avatarUrl)}" alt="">`
        : '';

    return `${image}<span aria-hidden="true">${initial}</span>`;
}

function updateHeaderAvatar(user) {
    const headerUser = document.getElementById('headerUser');
    if (!headerUser || !user) return;

    const username = user.username || 'User';
    headerUser.hidden = false;
    headerUser.innerHTML = avatarMarkup(username, user.avatar_url);
    headerUser.href = '/profile.html';
    headerUser.className = `avatar-link avatar-color-${getAvatarColor(username)}`;
    headerUser.title = username;
    headerUser.setAttribute('aria-label', `Профиль: ${username}`);
}

function channelUrl(userId) {
    const id = Number(userId);
    return Number.isSafeInteger(id) && id > 0
        ? `/channel.html?id=${id}`
        : '/';
}

function loginButtonMarkup() {
    return '<a class="profile-button login-button" href="/login.html"><span class="profile-button-text">Войти</span></a>';
}

async function initCommon() {
    const authLink = document.getElementById('authLink');
    const headerUser = document.getElementById('headerUser');

    try {
        const token = await fetch('/api/csrf-token', {
            credentials: 'same-origin'
        }).then(r => r.json());

        csrfToken = token.csrfToken;

        const me = await api('/api/me');
        const user = me.user;
        window.currentUserId = user?.id || null;

        if (user) {
            // Кнопка профиля
            if (authLink) {
                authLink.href = '/profile.html';
                authLink.classList.add('profile-button');
                authLink.classList.remove('login-button');

                const text = authLink.querySelector('.profile-button-text');
                const arrow = authLink.querySelector('.profile-button-arrow');

                if (text) text.textContent = 'Профиль';
            }

            updateHeaderAvatar(user);

        } else {
            // Пользователь не авторизован
            if (authLink) {
                authLink.href = '/login.html';
                authLink.classList.add('profile-button', 'login-button');

                const text = authLink.querySelector('.profile-button-text');
                const arrow = authLink.querySelector('.profile-button-arrow');

                if (text) text.textContent = 'Войти';
            }

            if (headerUser) {
                headerUser.hidden = true;
                headerUser.replaceChildren();
            }
        }

    } catch (e) {
        console.error('Ошибка инициализации шапки:', e);
        window.currentUserId = null;

        if (authLink) {
            authLink.href = '/login.html';
            authLink.classList.add('profile-button', 'login-button');
            const text = authLink.querySelector('.profile-button-text');
            if (text) text.textContent = 'Войти';
        }

        if (headerUser) {
            headerUser.hidden = true;
            headerUser.replaceChildren();
        }
    }
}

document.addEventListener('error', event => {
    if (event.target instanceof HTMLImageElement && event.target.classList.contains('avatar-image')) {
        event.target.remove();
    }
}, true);


// Защита HTML
function escapeHTML(value = '') {
    return String(value).replace(/[&<>"']/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[ch]));
}


// Цвет аватарки в зависимости от имени
function getAvatarColor(username) {
    let hash = 0;

    for (let i = 0; i < username.length; i++) {
        hash = username.charCodeAt(i) + ((hash << 5) - hash);
    }

    return Math.abs(hash) % 8;
}


// Форматирование просмотров
function formatViews(n) {
    const x = Number(n) || 0;

    return x >= 1e6
        ? (x / 1e6).toFixed(1) + ' млн просмотров'
        : x >= 1000
            ? (x / 1000).toFixed(1) + ' тыс. просмотров'
            : x + ' просмотров';
}

function formatVideoTime(seconds) {
    if (!Number.isFinite(Number(seconds)) || Number(seconds) < 0) return '0:00';
    const total = Math.floor(Number(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const remainder = String(total % 60).padStart(2, '0');
    return hours
        ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}`
        : `${minutes}:${remainder}`;
}


// Карточка видео
function videoCard(v) {
    const image = v.thumbnail_url
        ? `<img src="${escapeHTML(v.thumbnail_url)}" alt="">`
        : `<div class="thumb-placeholder">▶</div>`;

    const avatarColor = getAvatarColor(v.username || 'user');
    const hasWatchProgress = v.progress_seconds !== undefined;
    const duration = Number(v.duration) || 0;
    const progress = Math.max(0, Math.min(Number(v.progress_seconds) || 0, duration));
    const progressPercent = duration > 0 ? (progress / duration) * 100 : 0;
    const progressMarkup = hasWatchProgress
        ? `<div class="video-progress-track" aria-label="Просмотрено ${Math.round(progressPercent)}%">
               <span style="width:${progressPercent}%"></span>
           </div>`
        : '';
    const resumeMarkup = hasWatchProgress
        ? `<small class="resume-time">Продолжить с ${formatVideoTime(v.progress_seconds)}</small>`
        : '';
    const authorName = v.username || 'Автор';
    const authorLink = channelUrl(v.author_id);

    return `
        <article class="video-card">
            <a href="/watch.html?id=${Number(v.id)}" class="video-card-watch" aria-label="Смотреть: ${escapeHTML(v.title)}">
                <div class="thumb">
                    ${image}
                    ${progressMarkup}
                </div>

                <h3 class="video-title">${escapeHTML(v.title)}</h3>
            </a>

            <div class="video-info">
                <a class="video-channel-link" href="${authorLink}" aria-label="Канал: ${escapeHTML(authorName)}">
                    <div class="avatar avatar-color-${avatarColor}">
                        ${avatarMarkup(authorName, v.avatar_url)}
                    </div>
                    <span>${escapeHTML(authorName)}</span>
                </a>

                <div class="video-text">
                    <p>${formatViews(v.views)} · ${new Date(v.created_at).toLocaleDateString('ru-RU')}</p>
                    ${resumeMarkup}
                </div>
            </div>
        </article>
    `;
}

function initSidebarMovement() {
    const sidebar = document.querySelector('.sidebar');

    if (!sidebar || window.innerWidth <= 768) return;

    let ticking = false;

    function updateSidebar() {
        const scrollY = window.scrollY;

        // Небольшое смещение вниз при прокрутке
        const offset = Math.min(scrollY * 0.08, 45);

        sidebar.style.setProperty('--sidebar-offset', `${offset}px`);

        ticking = false;
    }

    window.addEventListener('scroll', () => {
        if (!ticking) {
            window.requestAnimationFrame(updateSidebar);
            ticking = true;
        }
    }, { passive: true });

    updateSidebar();
}


document.addEventListener('DOMContentLoaded', () => {
    initCommon();
    setActiveSidebarLink();
    initSidebarMovement();
});

window.addEventListener('hashchange', setActiveSidebarLink);
window.addEventListener('popstate', setActiveSidebarLink);