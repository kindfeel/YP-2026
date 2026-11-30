

async function loadProfile() {
  const data = await api('/api/profile');
  const u = data.user;

  window.profileData = u;
  updateHeaderAvatar(u);
  document.getElementById('removeAvatarButton').hidden = !u.avatar_url;

  document.getElementById('profileAvatar').textContent =
    (u.username || 'U')[0].toUpperCase();
  document.getElementById('profileAvatarPreview').textContent =
    (u.username || 'U')[0].toUpperCase();

  const avatarElements = [
    document.getElementById('profileAvatar'),
    document.getElementById('profileAvatarPreview')
  ];
  avatarElements.forEach(element => {
    element.classList.remove('has-image');
    element.style.backgroundImage = '';
    if (u.avatar_url) {
      element.style.backgroundImage = `url("${escapeHTML(u.avatar_url)}")`;
      element.textContent = '';
      element.classList.add('has-image');
    } else {
      element.textContent = (u.username || 'U')[0].toUpperCase();
    }
  });

  document.getElementById('profileName').textContent = u.username;
  document.getElementById('profileEmail').textContent = u.email;

  document.getElementById('videoStat').textContent = data.stats.videos;
  document.getElementById('subscriberStat').textContent = data.stats.subscribers;
  const form = document.getElementById('profileForm');

  // Заполняем поля формы
  form.elements.namedItem('username').value = u.username || '';
  form.elements.namedItem('description').value = u.description || '';
  form.elements.namedItem('links').value = Array.isArray(u.links)
    ? u.links.join('\n')
    : '';

  // Краткое описание канала
  const description = u.description?.trim() || '';

  document.getElementById('profileDescription').textContent =
    description || 'Описание канала пока не добавлено.';

  const videosContainer = document.getElementById('myVideos');

  if (!data.videos.length) {
    videosContainer.innerHTML =
      '<p class="muted">Вы ещё не загрузили видео.</p>';
    return;
  }

  videosContainer.innerHTML = data.videos.map(video => `
        <div class="my-video-item"
             data-video-id="${Number(video.id)}"
             role="link"
             tabindex="0">

            <div class="thumb">
                ${video.thumbnail_url
                  ? `<img src="${escapeHTML(video.thumbnail_url)}" alt="">`
                  : '<div class="thumb-placeholder">▶</div>'}
            </div>

            <div class="dv-flex">
                <div class="grow">
                    <b>${escapeHTML(video.title)}</b>
                    <small>${formatViews(video.views)}</small>
                </div>

                <button class="danger-button remove-video-button"
                        data-video-id="${Number(video.id)}">
                    Удалить
                </button>
            </div>
        </div>
    `).join('');
}


document.querySelectorAll('.my-video-item[data-video-id]').forEach(card => {
  card.addEventListener('click', (event) => {
    if (event.target.closest('.danger-button')) return;

    const videoId = card.dataset.videoId;
    window.location.href = `/watch.html?id=${encodeURIComponent(videoId)}`;
  });
});


// Удаление видео
async function removeVideo(id) {
  if (!confirm('Удалить это видео?')) return;

  try {
    await api('/api/videos/' + id, {
      method: 'DELETE'
    });

    await loadProfile();
  } catch (error) {
    alert(error.message);
  }
}

function initProfileModal() {
  const modal = document.getElementById('profileInfoModal');
  const openButton = document.getElementById('openProfileInfo');
  const closeButton = document.getElementById('closeProfileModal');

  const description = document.getElementById('modalChannelDescription');
  const linksContainer = document.getElementById('modalChannelLinks');
  const createdAt = document.getElementById('modalCreatedAt');

  function openModal() {
    const data = window.profileData;

    if (!data) return;

    description.textContent =
      data.description?.trim() || 'Описание канала пока не добавлено.';

    linksContainer.replaceChildren();

    const links = Array.isArray(data.links) ? data.links : [];

    if (!links.length) {
      const empty = document.createElement('p');
      empty.className = 'profile-modal-empty';
      empty.textContent = 'Пользователь пока не добавил ссылки.';
      linksContainer.appendChild(empty);
    } else {
      links.forEach(link => {
        try {
          const url = new URL(link);

          if (!['http:', 'https:'].includes(url.protocol)) return;

          const anchor = document.createElement('a');
          anchor.className = 'profile-modal-link';
          anchor.href = url.href;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';

          const hostname = document.createElement('span');
          hostname.textContent = url.hostname;

          const arrow = document.createElement('span');

          anchor.append(hostname, arrow);
          linksContainer.appendChild(anchor);
        } catch {
          // Некорректные ссылки не отображаем.
        }
      });

      if (!linksContainer.children.length) {
        const empty = document.createElement('p');
        empty.className = 'profile-modal-empty';
        empty.textContent = 'Пользователь пока не добавил ссылки.';
        linksContainer.appendChild(empty);
      }
    }

    if (data.created_at) {
      const date = new Date(data.created_at);

      createdAt.textContent = Number.isNaN(date.getTime())
        ? 'Дата неизвестна'
        : date.toLocaleDateString('ru-RU', {
          day: 'numeric',
          month: 'long',
          year: 'numeric'
        });
    } else {
      createdAt.textContent = 'Дата неизвестна';
    }

    modal.hidden = false;
    document.body.classList.add('modal-open');

    requestAnimationFrame(() => {
      modal.classList.add('is-visible');
    });

    closeButton.focus();
  }

  function closeModal() {
    modal.classList.remove('is-visible');
    document.body.classList.remove('modal-open');

    setTimeout(() => {
      modal.hidden = true;
      openButton.focus();
    }, 250);
  }

  openButton.addEventListener('click', openModal);
  closeButton.addEventListener('click', closeModal);

  modal.addEventListener('click', event => {
    if (event.target === modal) {
      closeModal();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.hidden) {
      closeModal();
    }
  });
}


// Открытие и закрытие панели редактирования

function initEditPanel() {
  const modal = document.getElementById('profileEditModal');
  const openButton = document.getElementById('toggleEditPanel');
  const closeButton = document.getElementById('closeEditPanel');
  const cancelButton = document.getElementById('cancelEditPanel');

  function openPanel() {
    modal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => modal.classList.add('is-visible'));
    openButton.setAttribute('aria-expanded', 'true');
  }

  function closePanel() {
    modal.classList.remove('is-visible');
    document.body.classList.remove('modal-open');
    openButton.setAttribute('aria-expanded', 'false');
    setTimeout(() => {
      modal.hidden = true;
      openButton.focus();
    }, 250);
  }

  openButton.addEventListener('click', openPanel);
  closeButton.addEventListener('click', closePanel);
  cancelButton.addEventListener('click', closePanel);
  modal.addEventListener('click', event => {
    if (event.target === modal) closePanel();
  });
}

function initAvatarUpload() {
  const input = document.getElementById('avatarInput');
  const message = document.getElementById('avatarMessage');
  const removeButton = document.getElementById('removeAvatarButton');
  if (!input) return;

  input.addEventListener('change', async () => {
    if (!input.files?.[0]) return;
    const formData = new FormData();
    formData.append('avatar', input.files[0]);
    message.textContent = 'Загрузка фото...';

    try {
      await api('/api/avatar', { method: 'POST', body: formData });
      message.textContent = 'Фото профиля обновлено.';
      await loadProfile();
    } catch (error) {
      message.textContent = error.message;
    }
  });

  removeButton.addEventListener('click', async () => {
    removeButton.disabled = true;
    message.textContent = 'Удаление фото...';

    try {
      await api('/api/avatar', {
        method: 'DELETE',
        body: JSON.stringify({})
      });
      await loadProfile();
      message.textContent = 'Фото профиля удалено.';
    } catch (error) {
      message.textContent = error.message;
    } finally {
      removeButton.disabled = false;
    }
  });
}

function initUploadModal() {
  const modal = document.getElementById('uploadModal');
  const openButton = document.getElementById('openUploadModal');
  const closeButton = document.getElementById('closeUploadModal');
  const cancelButton = document.getElementById('cancelUploadModal');
  const form = document.getElementById('uploadForm');
  const thumbnailInput = form.elements.namedItem('thumbnail');
  const thumbnailPreview = document.getElementById('thumbnailPreview');
  const thumbnailPlaceholder = document.getElementById('thumbnailPlaceholder');

  function openModal() {
    modal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => modal.classList.add('is-visible'));
  }

  function closeModal() {
    modal.classList.remove('is-visible');
    document.body.classList.remove('modal-open');
    setTimeout(() => modal.hidden = true, 250);
  }

  openButton.addEventListener('click', openModal);
  closeButton.addEventListener('click', closeModal);
  cancelButton.addEventListener('click', closeModal);
  modal.addEventListener('click', event => {
    if (event.target === modal) closeModal();
  });

  thumbnailInput.addEventListener('change', () => {
    const file = thumbnailInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      thumbnailPreview.src = reader.result;
      thumbnailPreview.hidden = false;
      thumbnailPlaceholder.hidden = true;
    };
    reader.readAsDataURL(file);
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (!modal.hidden) closeModal();
      if (!document.getElementById('profileEditModal').hidden) {
        document.getElementById('closeEditPanel').click();
      }
    }
  });
}



// Инициализация страницы
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await loadProfile();

    initProfileModal();

    const categories = await api('/api/categories');

    document.getElementById('uploadCategory').innerHTML =
      '<option value="">Без категории</option>' +
      categories.map(category => `
                <option value="${Number(category.id)}">
                    ${escapeHTML(category.name)}
                </option>
            `).join('');

  } catch (error) {
    location.href = '/login.html';
    return;
  }

  initEditPanel();
  initAvatarUpload();
  initUploadModal();


  // Сохранение профиля

document.getElementById('profileForm').addEventListener('submit', async event => {
    event.preventDefault();

    const form = event.target;
    const message = document.getElementById('profileMessage');

    const username = form.elements.namedItem('username').value;
    const description = form.elements.namedItem('description').value;

    // Сохраняем исходный текст, чтобы не потерять его при ошибке
    const linksText = form.elements.namedItem('links').value;

    const links = linksText
        .split('\n')
        .map(link => link.trim())
        .filter(Boolean);

    message.textContent = 'Сохранение...';

    try {
        const result = await api('/api/profile', {
            method: 'PUT',
            body: JSON.stringify({
                username,
                description,
                links
            })
        });

        // Проверяем, что сервер действительно вернул сохранённые ссылки
        const savedLinks = result.user?.links;

        if (!Array.isArray(savedLinks) || savedLinks.length !== links.length) {
            throw new Error('Сервер не подтвердил сохранение ссылок. Проверьте данные.');
        }

        message.textContent = 'Профиль успешно обновлён.';

        await loadProfile();

    } catch (error) {
        // Восстанавливаем введённый текст, даже если произошла ошибка
        form.elements.namedItem('links').value = linksText;

        message.textContent = error.message;
    }
});



  // Загрузка видео
  document.getElementById('uploadForm').addEventListener('submit', async event => {
    event.preventDefault();

    const form = event.target;
    const message = document.getElementById('uploadMessage');

    message.textContent = 'Загрузка видео...';

    const formData = new FormData(form);

    try {
      const result = await api('/api/videos', {
        method: 'POST',
        body: formData
      });

      message.textContent = result.message || 'Видео успешно опубликовано!';

      form.reset();
      document.getElementById('thumbnailPreview').hidden = true;
      document.getElementById('thumbnailPreview').removeAttribute('src');
      document.getElementById('thumbnailPlaceholder').hidden = false;
      document.getElementById('closeUploadModal').click();

      await loadProfile();

    } catch (error) {
      message.textContent = error.message;
    }
  });



  const videosContainer = document.getElementById('myVideos');

  // Переход к видео и удаление
  videosContainer.addEventListener('click', event => {
    const button = event.target.closest('.remove-video-button');

    if (button) {
      const videoId = Number(button.dataset.videoId);

      if (Number.isInteger(videoId) && videoId > 0) {
        removeVideo(videoId);
      }

      return;
    }

    const card = event.target.closest('.my-video-item[data-video-id]');

    if (!card) return;

    const videoId = Number(card.dataset.videoId);

    if (Number.isInteger(videoId) && videoId > 0) {
      location.href = `/watch.html?id=${encodeURIComponent(videoId)}`;
    }
  });

  // Поддержка клавиатуры
  videosContainer.addEventListener('keydown', event => {
    const card = event.target.closest('.my-video-item[data-video-id]');

    if (!card || event.target.closest('button')) return;

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();

      const videoId = Number(card.dataset.videoId);

      if (Number.isInteger(videoId) && videoId > 0) {
        location.href = `/watch.html?id=${encodeURIComponent(videoId)}`;
      }
    }
  });



  // Выход из аккаунта
  document.getElementById('logoutButton').addEventListener('click', async () => {
    try {
      await api('/api/logout', {
        method: 'POST',
        body: '{}'
      });

      location.href = '/';

    } catch (error) {
      alert(error.message);
    }
  });


  // Удаление аккаунта
  document.getElementById('deleteAccountButton').addEventListener('click', async () => {
    if (!confirm('Аккаунт и связанные данные будут удалены. Продолжить?')) {
      return;
    }

    try {
      await api('/api/account', {
        method: 'DELETE'
      });

      location.href = '/';

    } catch (error) {
      alert(error.message);
    }
  });
});
