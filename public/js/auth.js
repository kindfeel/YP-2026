document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('loginForm') || document.getElementById('registerForm');
  if (!form) return;

  const blockedModal = document.getElementById('blockedAccountModal');
  const closeModalButton = document.getElementById('closeBlockedAccountModal');
  const acknowledgeButton = document.getElementById('acknowledgeBlockedAccount');
  const message = document.getElementById('formMessage');

  function openBlockedModal() {
    if (!blockedModal) return;

    blockedModal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => blockedModal.classList.add('is-visible'));
    closeModalButton.focus();
  }

  function closeBlockedModal() {
    if (!blockedModal) return;

    blockedModal.classList.remove('is-visible');
    document.body.classList.remove('modal-open');
    window.setTimeout(() => {
      if (blockedModal.classList.contains('is-visible')) return;
      blockedModal.hidden = true;
      form.querySelector('[type="submit"]')?.focus();
    }, 250);
  }

  if (blockedModal) {
    closeModalButton.addEventListener('click', closeBlockedModal);
    acknowledgeButton.addEventListener('click', closeBlockedModal);
    blockedModal.addEventListener('click', event => {
      if (event.target === blockedModal) closeBlockedModal();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !blockedModal.hidden) closeBlockedModal();
    });

    if (new URLSearchParams(location.search).get('account') === 'deleted') {
      openBlockedModal();
      history.replaceState(null, '', location.pathname);
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    message.textContent = 'Обработка...';
    const data = Object.fromEntries(new FormData(form).entries());

    try {
      await api(form.id === 'loginForm' ? '/api/login' : '/api/register', {
        method: 'POST',
        body: JSON.stringify(data)
      });
      location.href = '/';
    } catch (error) {
      if (error.code === 'ACCOUNT_DELETED') {
        message.textContent = '';
        openBlockedModal();
      } else {
        message.textContent = error.message;
      }
    }
  });
});
