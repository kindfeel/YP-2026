let activeCategory = '';

function moveCategoryIndicator(button, animate = true) {
    const box = document.getElementById('categoryChips');
    const indicator = box?.querySelector('.chip-indicator');

    if (!button || !indicator) return;

    indicator.style.left = `${button.offsetLeft}px`;
    indicator.style.top = `${button.offsetTop}px`;
    indicator.style.width = `${button.offsetWidth}px`;
    indicator.style.height = `${button.offsetHeight}px`;
    indicator.style.opacity = '1';

    if (animate) {
        indicator.classList.add('is-moving');

        clearTimeout(indicator.animationTimer);

        indicator.animationTimer = setTimeout(() => {
            indicator.classList.remove('is-moving');
        }, 350);
    }
}

async function loadCategories() {
    const cats = await api('/api/categories');

    const box = document.getElementById('categoryChips');

    box.innerHTML = `
        <button class="chip active" data-category="">Все</button>
        ${cats.map(c => `
            <button class="chip" data-category="${escapeHTML(c.slug)}">
                ${escapeHTML(c.name)}
            </button>
        `).join('')}
        <span class="chip-indicator" aria-hidden="true"></span>
    `;

    const allButtons = box.querySelectorAll('.chip');
    const indicator = box.querySelector('.chip-indicator');

    // Начальное положение подложки
    requestAnimationFrame(() => {
        moveCategoryIndicator(box.querySelector('.chip.active'), false);
    });

    // Наведение — подложка перетекает к категории
    box.addEventListener('pointerover', e => {
        const button = e.target.closest('.chip');

        if (!button || !box.contains(button)) return;

        moveCategoryIndicator(button);
    });

    // Убрали курсор — подложка возвращается к выбранной категории
    box.addEventListener('pointerleave', () => {
        const activeButton = box.querySelector('.chip.active');

        moveCategoryIndicator(activeButton);
    });

    // Выбор категории
    box.addEventListener('click', e => {
        const button = e.target.closest('.chip');

        if (!button || !box.contains(button)) return;

        activeCategory = button.dataset.category;

        allButtons.forEach(item => {
            item.classList.toggle('active', item === button);
        });

        moveCategoryIndicator(button);

        loadVideos();
    });

    // Пересчитываем положение при изменении ширины окна
    window.addEventListener('resize', () => {
        const activeButton = box.querySelector('.chip.active');

        moveCategoryIndicator(activeButton, false);
    });
}

async function loadVideos() {
    const q = document.getElementById('searchInput').value.trim();
    const sort = document.getElementById('sortSelect').value;

    const params = new URLSearchParams({
        q,
        sort,
        category: activeCategory
    });

    const videos = await api('/api/videos?' + params);

    document.getElementById('videoHeading').textContent =
        q ? 'Результаты поиска' : 'Рекомендуемые видео';

    document.getElementById('videoGrid').innerHTML = videos.length
        ? videos.map(videoCard).join('')
        : '<div class="empty-state">Пока нет видео. Зайдите позже или загрузите первое видео!</div>';
}

document.addEventListener('DOMContentLoaded', async () => {
    document.getElementById('searchForm').addEventListener('submit', e => {
        e.preventDefault();
        loadVideos();
    });

    document.getElementById('sortSelect').addEventListener('change', loadVideos);

    try {
        await loadCategories();
        await loadVideos();
    } catch (e) {
        document.getElementById('videoGrid').innerHTML = `
            <div class="empty-state">
                ${escapeHTML(e.message)}
                <br>
                Проверьте подключение PostgreSQL и выполните schema.sql.
            </div>
        `;
    }

    const q = new URLSearchParams(location.search).get('q');

    if (q) {
        document.getElementById('searchInput').value = q;
        loadVideos();
    }
});