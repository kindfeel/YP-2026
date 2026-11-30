function formatChannelDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
}

function renderChannelLinks(links) {
  const container = document.getElementById('channelModalLinks');
  const safeLinks = Array.isArray(links) ? links : [];
  let validLinks = 0;

  container.replaceChildren();

  safeLinks.forEach(link => {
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
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      anchor.append(hostname, arrow);
      container.appendChild(anchor);
      validLinks++;
    } catch {
      // Некорректные ссылки не отображаем.
    }
  });

  if (!validLinks) {
    const empty = document.createElement('p');
    empty.className = 'profile-modal-empty';
    empty.textContent = 'Пользователь пока не добавил ссылки.';
    container.appendChild(empty);
  }
}

function initChannelModal() {
  const modal = document.getElementById('channelInfoModal');
  const openButton = document.getElementById('openChannelInfo');
  const closeButton = document.getElementById('closeChannelModal');

  function openModal() {
    modal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => modal.classList.add('is-visible'));
    closeButton.focus();
  }

  function closeModal() {
    modal.classList.remove('is-visible');
    document.body.classList.remove('modal-open');
    window.setTimeout(() => {
      if (modal.classList.contains('is-visible')) return;
      modal.hidden = true;
      openButton.focus();
    }, 250);
  }

  openButton.addEventListener('click', openModal);
  closeButton.addEventListener('click', closeModal);
  modal.addEventListener('click', event => {
    if (event.target === modal) closeModal();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.hidden) closeModal();
  });
}

function initChannelSubscription(channelId, viewer) {
  const actions = document.getElementById('channelActions');
  const loginLink = document.getElementById('channelLoginLink');
  const button = document.getElementById('channelSubscribeButton');
  const buttonText = button.querySelector('.profile-button-text');

  if (viewer.isOwner) return;

  actions.hidden = false;
  if (!viewer.isAuthenticated) {
    loginLink.hidden = false;
    return;
  }

  button.hidden = false;
  buttonText.textContent = viewer.subscribed ? 'Вы подписаны' : 'Подписаться';
  button.setAttribute('aria-pressed', String(Boolean(viewer.subscribed)));
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;

    try {
      const result = await api('/api/users/' + channelId + '/subscribe', {
        method: 'POST',
        body: JSON.stringify({})
      });

      buttonText.textContent = result.subscribed ? 'Вы подписаны' : 'Подписаться';
      button.setAttribute('aria-pressed', String(Boolean(result.subscribed)));
      document.getElementById('channelSubscriberCount').textContent =
        Number(result.subscribers) || 0;
    } catch (error) {
      alert(error.message);
    } finally {
      button.disabled = false;
    }
  });
}

async function loadChannel() {
  initChannelModal();
  const channelId = new URLSearchParams(location.search).get('id');
  const state = document.getElementById('channelState');
  const content = document.getElementById('channelContent');

  if (!channelId || !/^\d+$/.test(channelId) || Number(channelId) <= 0) {
    state.textContent = 'Канал не найден. Проверьте ссылку и попробуйте ещё раз.';
    return;
  }

  try {
    const data = await api('/api/channels/' + encodeURIComponent(channelId));
    const channel = data.channel;
    const username = channel.username || 'Автор';
    const avatar = document.getElementById('channelAvatar');

    document.title = `${username} — канал VidTube`;
    avatar.className = `avatar avatar-large avatar-color-${getAvatarColor(username)}`;
    avatar.innerHTML = avatarMarkup(username, channel.avatar_url);
    document.getElementById('channelName').textContent = username;
    document.getElementById('channelVideoCount').textContent = Number(data.stats.videos) || 0;
    document.getElementById('channelSubscriberCount').textContent = Number(data.stats.subscribers) || 0;
    initChannelSubscription(channelId, data.viewer);
    const description = channel.description?.trim() || 'Описание канала пока не добавлено.';
    document.getElementById('channelDescriptionPreview').textContent = description;
    document.getElementById('channelModalDescription').textContent = description;
    document.getElementById('channelModalCreatedAt').textContent = formatChannelDate(channel.created_at);
    renderChannelLinks(channel.links);

    const videos = document.getElementById('channelVideos');
    videos.innerHTML = data.videos.length
      ? data.videos.map(videoCard).join('')
      : '<div class="empty-state">У автора пока нет опубликованных видео.</div>';

    state.hidden = true;
    content.hidden = false;
  } catch (error) {
    state.textContent = error.message;
  }
}

document.addEventListener('DOMContentLoaded', loadChannel);
