(async () => {
  const api = '/api/client-admin/smart-applications';
  const configApi = '/api/client-admin/smart-config';
  const form = document.getElementById('appForm');
  const editor = document.getElementById('appEditor');
  const list = document.getElementById('appsList');
  const message = document.getElementById('appsMessage');
  const scopesBox = document.getElementById('appScopeOptions');
  let supportedScopes = [],
    supportedLaunchTypes = [],
    apps = [];
  const parseLines = (value) =>
    String(value || '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
  async function json(url, options) {
    const r = await ClientAdmin.api(url, options);
    if (!r || !r.ok)
      throw new Error(
        (await r?.json().catch(() => null))?.message || 'Request failed',
      );
    return r.status === 204 ? null : r.json();
  }
  function renderScopes(selected = []) {
    const q = (
      document.getElementById('appScopeSearch').value || ''
    ).toLowerCase();
    scopesBox.innerHTML =
      supportedScopes
        .filter((s) => s.toLowerCase().includes(q))
        .map(
          (s) =>
            `<label><input type="checkbox" name="allowedScopes" value="${s.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}" ${selected.includes(s) ? 'checked' : ''}> <span>${s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</span></label>`,
        )
        .join('') || '<small>No matching client-supported scopes.</small>';
  }
  let currentPage = 1;
  let pageSize = 10;
  let searchTerm = '';
  let totalApps = 0;
  let totalPages = 0;
  let loadSequence = 0;

  function renderApps() {
    const first = totalApps === 0 ? 0 : (currentPage - 1) * pageSize + 1;
    const last = Math.min(currentPage * pageSize, totalApps);
    document.getElementById('appsCount').textContent =
      totalApps === 0 ? 'No applications found' : `Showing ${first}-${last} of ${totalApps}`;

    list.innerHTML =
      apps
        .map(
          (a) =>
            `<article class="settings-section"><div class="section-heading"><div><h3>${escapeHtml(a.name)}</h3><p>App ID: <code>${escapeHtml(a.id)}</code></p></div><span>${a.enabled ? 'Enabled' : 'Disabled'}</span></div><p><strong>Redirect URLs</strong><br>${(a.redirectUris || []).map(escapeHtml).join('<br>') || 'None configured'}</p><p><strong>Post-logout redirect URLs</strong><br>${(a.postLogoutRedirectUris || []).map(escapeHtml).join('<br>') || 'None configured'}</p><p><strong>Scopes:</strong> ${(a.allowedScopes || []).length} · <strong>Launch modes:</strong> ${(a.launchTypes || []).map(escapeHtml).join(', ') || 'None'}</p><div class="settings-actions"><button type="button" data-edit="${escapeHtml(a.id)}" class="secondary">Edit</button><button type="button" data-delete="${escapeHtml(a.id)}" class="secondary">Delete</button></div></article>`,
        )
        .join('') || `<p>${searchTerm ? 'No SMART applications match your search.' : 'No SMART applications registered yet.'}</p>`;

    const pagination = document.getElementById('appsPagination');
    if (totalPages <= 1) {
      pagination.innerHTML = '';
      return;
    }

    const pageButtons = [];
    const windowStart = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
    const windowEnd = Math.min(totalPages, windowStart + 4);
    for (let page = windowStart; page <= windowEnd; page += 1) {
      pageButtons.push(
        `<button type="button" class="secondary${page === currentPage ? ' active' : ''}" data-page="${page}" aria-current="${page === currentPage ? 'page' : 'false'}">${page}</button>`,
      );
    }
    pagination.innerHTML =
      `<button type="button" class="secondary" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>Previous</button>` +
      pageButtons.join('') +
      `<button type="button" class="secondary" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Next</button>`;
  }
  function escapeHtml(v) {
    return String(v ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  }
  function reset() {
    form.reset();
    form.elements.id.value = '';
    form.elements.enabled.checked = true;
    document.getElementById('editorTitle').textContent =
      'New SMART application';
    renderScopes();
    editor.hidden = true;
  }
  function edit(a) {
    editor.hidden = false;
    form.elements.id.value = a.id;
    form.elements.name.value = a.name;
    form.elements.redirectUris.value = (a.redirectUris || []).join('\n');
    // Populate the app-level RP-Initiated Logout destinations when editing.
    // Keep the textarea empty only when the API returns no configured values.
    form.elements.postLogoutRedirectUris.value = (
      a.postLogoutRedirectUris || []
    ).join('\n');
    form.elements.enabled.checked = !!a.enabled;
    form
      .querySelectorAll('[name="launchTypes"]')
      .forEach((x) => (x.checked = (a.launchTypes || []).includes(x.value)));
    document.getElementById('editorTitle').textContent =
      'Edit SMART application';
    renderScopes(a.allowedScopes || []);
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function load() {
    const requestId = ++loadSequence;
    try {
      const c = await json(configApi);
      supportedScopes = c.allowedScopes || [];
      supportedLaunchTypes = c.launchTypes || [];
      form.querySelectorAll('[name="launchTypes"]').forEach((x) => {
        x.disabled = !supportedLaunchTypes.includes(x.value);
        x.parentElement.title = x.disabled
          ? 'Enable this launch mode in SMART configuration first'
          : '';
      });

      const query = new URLSearchParams({
        page: String(currentPage),
        pageSize: String(pageSize),
        search: searchTerm,
      });
      const result = await json(`${api}?${query.toString()}`);
      if (requestId !== loadSequence) return;

      // Accept the legacy array response during rolling deployments, while
      // using server-side pagination when the updated API is deployed.
      if (Array.isArray(result)) {
        apps = result;
        totalApps = result.length;
        totalPages = totalApps ? 1 : 0;
        currentPage = 1;
      } else {
        apps = result.items || [];
        totalApps = Number(result.total) || 0;
        totalPages = Number(result.totalPages) || 0;
        currentPage = Number(result.page) || currentPage;
      }

      renderApps();
      message.textContent = c.enabled
        ? ''
        : 'Enable SMART in SMART configuration before adding apps.';
      document.getElementById('newApp').disabled = !c.enabled;
    } catch (e) {
      if (requestId === loadSequence) message.textContent = e.message;
    }
  }
  document.getElementById('newApp').addEventListener('click', () => {
    reset();
    editor.hidden = false;
    renderScopes();
  });
  document.getElementById('cancelApp').addEventListener('click', reset);
  document
    .getElementById('appScopeSearch')
    .addEventListener('input', () =>
      renderScopes(
        [...scopesBox.querySelectorAll('input:checked')].map((x) => x.value),
      ),
    );
  list.addEventListener('click', async (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const editId = button.dataset.edit;
    const deleteId = button.dataset.delete;
    if (editId) {
      const selected = apps.find((a) => a.id === editId);
      if (selected) edit(selected);
    }
    if (deleteId && confirm('Delete this SMART application?')) {
      try {
        await json(`${api}/${encodeURIComponent(deleteId)}`, { method: 'DELETE' });
        await load();
      } catch (err) {
        message.textContent = err.message;
      }
    }
  });

  document.getElementById('appsPagination').addEventListener('click', (e) => {
    const button = e.target.closest('button[data-page]');
    if (!button || button.disabled) return;
    const nextPage = Number(button.dataset.page);
    if (!Number.isInteger(nextPage) || nextPage < 1 || nextPage > totalPages) return;
    currentPage = nextPage;
    load();
  });

  let searchTimer;
  document.getElementById('appsSearch').addEventListener('input', (e) => {
    searchTerm = e.target.value.trim();
    currentPage = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(load, 250);
  });

  document.getElementById('appsPageSize').addEventListener('change', (e) => {
    pageSize = Math.min(100, Math.max(1, Number(e.target.value) || 10));
    currentPage = 1;
    load();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = new FormData(form);
    const body = {
      id: d.get('id') || undefined,
      name: String(d.get('name')).trim(),
      redirectUris: parseLines(d.get('redirectUris')),
      postLogoutRedirectUris: parseLines(d.get('postLogoutRedirectUris')),
      launchTypes: d.getAll('launchTypes'),
      allowedScopes: d.getAll('allowedScopes'),
      enabled: d.get('enabled') === 'on',
    };
    try {
      await json(api, { method: 'POST', body: JSON.stringify(body) });
      reset();
      await load();
      message.textContent = 'SMART application saved.';
    } catch (err) {
      message.textContent = err.message;
    }
  });
  await load();
})();
