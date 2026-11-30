async function loadAdmin() {
  const me = await api('/api/me');
  const currentUserId = Number(me.user.id);

  const [stats, users, videos, comments] = await Promise.all([
    api('/api/admin/stats'),
    api('/api/admin/users?q=' + encodeURIComponent(
      document.getElementById('userSearch').value
    )),
    api('/api/admin/videos?q=' + encodeURIComponent(
      document.getElementById('videoSearch').value
    )),
    api('/api/admin/comments?q=' + encodeURIComponent(
      document.getElementById('commentSearch').value
    ))
  ]);

  document.getElementById('statUsers').textContent = stats.users;
  document.getElementById('statVideos').textContent = stats.videos;
  document.getElementById('statComments').textContent = stats.comments;
  renderAdminVideos(videos);
  renderAdminComments(comments);

  document.getElementById('usersTable').innerHTML = users.map(u => `
    <tr>
        <td class="admin-user-cell">
            <div class="admin-user">
                <div class="avatar avatar-color-${getAvatarColor(u.username)}">
                     ${avatarMarkup(u.username, u.avatar_url)}
                </div>
                <span class="admin-user-name">${escapeHTML(u.username)}</span>
            </div>
        </td>

        <td class="admin-user-email">${escapeHTML(u.email)}</td>
        <td>${escapeHTML(u.role)}</td>
        <td>${u.video_count}</td>
        <td>${new Date(u.created_at).toLocaleDateString('ru-RU')}</td>

        <td class="admin-actions-cell">
          <button class="admin-action-button admin-details-button" type="button" data-action="details" data-id="${Number(u.id)}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v5m0-8h.01"></path></svg>
              <span>Подробнее</span>
          </button>

            ${Number(u.id) === currentUserId
      ? '<span class="deleted-status">Ваш аккаунт</span>'
      : u.deleted_at
        ? '<span class="deleted-status">Удалён</span>'
        : `<button class="admin-action-button admin-delete-button" type="button" data-action="delete" data-id="${Number(u.id)}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"></path></svg>
              <span>Удалить</span>
          </button>`
    }
        </td>
    </tr>
    `).join('') || '<tr><td colspan="6">Пользователи не найдены.</td></tr>';
}

function renderAdminVideos(videos) {
  document.getElementById('videosTable').innerHTML = videos.map(video => `
    <tr>
      <td class="admin-content-primary">${escapeHTML(video.title)}</td>
      <td>${escapeHTML(video.username)}</td>
      <td>${formatAdminDate(video.created_at)}</td>
      <td><span class="admin-content-status">${escapeHTML(video.status)} · ${escapeHTML(video.visibility)}</span></td>
      <td class="admin-actions-cell">
        <button class="admin-action-button admin-delete-button" type="button"
          data-content-action="delete-video" data-id="${Number(video.id)}"
          data-title="${escapeHTML(video.title)}" data-author="${escapeHTML(video.username)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"></path></svg>
          <span>Удалить</span>
        </button>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="5">Видео не найдены.</td></tr>';
}

function renderAdminComments(comments) {
  document.getElementById('commentsTable').innerHTML = comments.map(comment => `
    <tr>
      <td class="admin-content-primary admin-comment-body">${escapeHTML(comment.body)}</td>
      <td>${escapeHTML(comment.username)}</td>
      <td class="admin-comment-video">${escapeHTML(comment.video_title)}</td>
      <td>${formatAdminDate(comment.created_at)}</td>
      <td class="admin-actions-cell">
        <button class="admin-action-button admin-delete-button" type="button"
          data-content-action="delete-comment" data-id="${Number(comment.id)}"
          data-title="${escapeHTML(comment.body)}" data-author="${escapeHTML(comment.username)}"
          data-context="${escapeHTML(comment.video_title)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"></path></svg>
          <span>Удалить</span>
        </button>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="5">Комментарии не найдены.</td></tr>';
}

function getAvatarColor(username) {
    let hash = 0;

    for (let i = 0; i < username.length; i++) {
        hash = username.charCodeAt(i) + ((hash << 5) - hash);
    }

    return Math.abs(hash) % 8;
}


const adminModal = document.getElementById('adminUserModal');
let adminModalTrigger = null;
let activeModalRequest = 0;
let pendingDeleteId = null;
const adminContentDeleteModal = document.getElementById('adminContentDeleteModal');
let pendingContentDelete = null;
let contentDeleteTrigger = null;
let contentDeleteInProgress = false;

function showAdminModal(trigger) {
  adminModalTrigger = trigger;
  adminModal.hidden = false;
  requestAnimationFrame(() => adminModal.classList.add('is-visible'));
  document.getElementById('adminModalClose').focus();
}

function closeAdminModal() {
  activeModalRequest++;
  pendingDeleteId = null;
  adminModal.classList.remove('is-visible');

  window.setTimeout(() => {
    if (adminModal.classList.contains('is-visible')) return;

    adminModal.hidden = true;
    if (adminModalTrigger && adminModalTrigger.isConnected) {
      adminModalTrigger.focus();
    }
    adminModalTrigger = null;
  }, 250);
}

function setAdminModalMessage(message = '') {
  const element = document.getElementById('adminModalMessage');
  element.textContent = message;
  element.hidden = !message;
}

function setAdminModalMode(mode) {
  const isDelete = mode === 'delete';
  document.getElementById('adminUserDetails').hidden = isDelete;
  document.getElementById('adminDeleteConfirmation').hidden = !isDelete;
  document.getElementById('adminDetailsActions').hidden = isDelete;
  document.getElementById('adminDeleteActions').hidden = !isDelete;
  document.getElementById('adminModalTitle').textContent = isDelete
    ? 'Подтверждение удаления'
    : 'Информация о пользователе';
  setAdminModalMessage();
}

function formatAdminDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Дата неизвестна'
    : date.toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
}

// Получение подробной информации
async function showUser(id, trigger) {
  const requestId = ++activeModalRequest;
  setAdminModalMode('details');
  document.getElementById('adminUserName').textContent = 'Загрузка...';
  document.getElementById('adminUserEmail').textContent = '—';
  document.getElementById('adminUserId').textContent = String(id);
  document.getElementById('adminUserRole').textContent = '—';
  document.getElementById('adminUserVideoCount').textContent = '—';
  document.getElementById('adminUserCreated').textContent = '—';
  document.getElementById('adminUserStatus').textContent = '—';
  document.getElementById('adminUserDescription').textContent = '—';
  document.getElementById('adminUserAvatar').innerHTML = avatarMarkup('U', '');
  showAdminModal(trigger);

  try {
    const u = await api('/api/admin/users/' + id);
    if (requestId !== activeModalRequest) return;

    const username = u.username || 'Пользователь';
    const avatar = document.getElementById('adminUserAvatar');
    avatar.className = `avatar avatar-large avatar-color-${getAvatarColor(username)}`;
    avatar.innerHTML = avatarMarkup(username, u.avatar_url);

    document.getElementById('adminUserName').textContent = username;
    document.getElementById('adminUserEmail').textContent = u.email || 'Email не указан';
    document.getElementById('adminUserId').textContent = String(u.id);
    document.getElementById('adminUserRole').textContent = u.role || '—';
    document.getElementById('adminUserVideoCount').textContent = String(Number(u.video_count) || 0);
    document.getElementById('adminUserCreated').textContent = formatAdminDate(u.created_at);
    document.getElementById('adminUserStatus').textContent = u.deleted_at ? 'Удалён' : 'Активен';
    document.getElementById('adminUserDescription').textContent =
      u.description?.trim() || 'Пользователь пока ничего не рассказал о себе.';
  } catch (e) {
    if (requestId === activeModalRequest) setAdminModalMessage(e.message);
  }
}


function confirmUserDelete(id, trigger) {
  pendingDeleteId = id;
  setAdminModalMode('delete');
  const row = trigger.closest('tr');
  document.getElementById('adminDeleteUserName').textContent =
    row.querySelector('.admin-user-name')?.textContent || 'Пользователь';
  document.getElementById('adminDeleteUserEmail').textContent =
    row.querySelector('.admin-user-email')?.textContent || '';
  showAdminModal(trigger);
}

async function deleteUser() {
  if (!pendingDeleteId) return;

  const id = pendingDeleteId;
  const requestId = ++activeModalRequest;
  const button = document.getElementById('confirmUserDelete');
  button.disabled = true;
  button.textContent = 'Удаляем...';
  try {
    await api('/api/admin/users/' + id, {
      method: 'DELETE'
    });

    closeAdminModal();
    try {
      await loadAdmin();
      document.getElementById('adminMessage').textContent = '';
    } catch (error) {
      document.getElementById('adminMessage').textContent = error.message;
    }
  } catch (e) {
    if (requestId === activeModalRequest) {
      setAdminModalMessage(e.message);
    } else {
      document.getElementById('adminMessage').textContent = e.message;
    }
  } finally {
    button.disabled = false;
    button.textContent = 'Удалить аккаунт';
  }
}

function openContentDeleteModal(button) {
  const isVideo = button.dataset.contentAction === 'delete-video';
  pendingContentDelete = {
    type: isVideo ? 'video' : 'comment',
    id: Number(button.dataset.id)
  };
  contentDeleteTrigger = button;

  document.getElementById('adminContentDeleteTitle').textContent =
    isVideo ? 'Удалить видео?' : 'Удалить комментарий?';
  document.getElementById('adminContentDeleteName').textContent =
    button.dataset.title || (isVideo ? 'Видео' : 'Комментарий');
  document.getElementById('adminContentDeleteDescription').textContent = isVideo
    ? 'Видео и связанные с ним комментарии будут удалены с платформы.'
    : 'Комментарий и ответы на него будут удалены с платформы.';
  document.getElementById('adminContentDeleteAuthor').textContent =
    `Автор: ${button.dataset.author || 'неизвестен'}`;
  document.getElementById('adminContentDeleteContext').textContent =
    isVideo ? '' : `Видео: ${button.dataset.context || 'неизвестно'}`;
  document.getElementById('adminContentDeleteMessage').hidden = true;

  adminContentDeleteModal.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => adminContentDeleteModal.classList.add('is-visible'));
  document.getElementById('adminContentDeleteClose').focus();
}

function closeContentDeleteModal() {
  if (contentDeleteInProgress) return;

  adminContentDeleteModal.classList.remove('is-visible');
  document.body.classList.remove('modal-open');
  window.setTimeout(() => {
    if (adminContentDeleteModal.classList.contains('is-visible')) return;
    adminContentDeleteModal.hidden = true;
    if (contentDeleteTrigger && contentDeleteTrigger.isConnected) {
      contentDeleteTrigger.focus();
    }
    contentDeleteTrigger = null;
    pendingContentDelete = null;
  }, 250);
}

async function deleteAdminContent() {
  if (!pendingContentDelete || contentDeleteInProgress) return;

  const { type, id } = pendingContentDelete;
  if (!Number.isSafeInteger(id) || id <= 0) return;

  const confirmButton = document.getElementById('adminContentDeleteConfirm');
  const errorMessage = document.getElementById('adminContentDeleteMessage');
  contentDeleteInProgress = true;
  confirmButton.disabled = true;
  confirmButton.textContent = type === 'video' ? 'Удаляем видео...' : 'Удаляем комментарий...';

  try {
    await api(type === 'video' ? `/api/videos/${id}` : `/api/comments/${id}`, {
      method: 'DELETE'
    });

    adminContentDeleteModal.classList.remove('is-visible');
    document.body.classList.remove('modal-open');
    await new Promise(resolve => window.setTimeout(resolve, 250));
    adminContentDeleteModal.hidden = true;
    const searchToFocus = document.getElementById(
      type === 'video' ? 'videoSearch' : 'commentSearch'
    );
    contentDeleteTrigger = null;
    pendingContentDelete = null;
    try {
      await loadAdmin();
      document.getElementById('adminMessage').textContent = '';
    } catch (error) {
      document.getElementById('adminMessage').textContent = error.message;
    }
    searchToFocus.focus();
  } catch (error) {
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
  } finally {
    contentDeleteInProgress = false;
    confirmButton.disabled = false;
    confirmButton.textContent = 'Удалить';
  }
}


// Запуск панели администратора
document.addEventListener('DOMContentLoaded', async () => {
  const usersTable = document.getElementById('usersTable');
  const adminPage = document.querySelector('.admin-page');

  adminPage.addEventListener('click', event => {
    const button = event.target.closest('button[data-content-action]');
    if (button) openContentDeleteModal(button);
  });

  adminContentDeleteModal.addEventListener('click', event => {
    if (event.target === adminContentDeleteModal ||
      event.target.id === 'adminContentDeleteClose' ||
      event.target.id === 'adminContentDeleteCancel') {
      closeContentDeleteModal();
    }
  });
  document.getElementById('adminContentDeleteConfirm')
    .addEventListener('click', deleteAdminContent);

  // Обработка нажатий на кнопки таблицы
  usersTable.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');

    if (!button) return;

    const id = Number(button.dataset.id);

    if (button.dataset.action === 'details') {
      showUser(id, button);
    }

    if (button.dataset.action === 'delete') {
      confirmUserDelete(id, button);
    }
  });

  adminModal.addEventListener('click', event => {
    if (event.target === adminModal || event.target.closest('[data-modal-close]') ||
      event.target.id === 'adminModalClose') {
      closeAdminModal();
    }
  });

  document.getElementById('confirmUserDelete').addEventListener('click', deleteUser);

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !adminModal.hidden) closeAdminModal();
    if (event.key === 'Escape' && !adminContentDeleteModal.hidden) closeContentDeleteModal();
  });

  try {
    const me = await api('/api/me');

    if (!me.user || me.user.role !== 'admin') {
      document.querySelector('.admin-page').innerHTML =
        '<div class="panel">Доступ запрещён. Эта страница доступна только администратору.</div>';
      return;
    }

    await loadAdmin();

  } catch (e) {
    document.querySelector('.admin-page').innerHTML =
      '<div class="panel">Не удалось загрузить панель администратора. Войдите под администратором.</div>';

    return;
  }

  document.getElementById('userSearch').addEventListener('input', () => {
    clearTimeout(window.adminUserSearchTimer);
    window.adminUserSearchTimer = setTimeout(() => {
      loadAdmin().catch(console.error);
    }, 250);
  });

  ['videoSearch', 'commentSearch'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => {
      clearTimeout(window[id + 'Timer']);
      window[id + 'Timer'] = setTimeout(() => {
        loadAdmin().catch(error => {
          document.getElementById('adminMessage').textContent = error.message;
        });
      }, 250);
    });
  });
});