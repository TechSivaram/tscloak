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

    list.innerHTML = apps.length
      ? `<div class="smart-app-table-wrap"><table class="smart-app-table">
          <thead><tr>
            <th scope="col">Application</th>
            <th scope="col">App ID</th>
            <th scope="col">Authorization redirect URLs</th>
            <th scope="col">Post-logout redirect URLs</th>
            <th scope="col">Scopes</th>
            <th scope="col">Launch modes</th>
            <th scope="col">Status</th>
            <th scope="col">Actions</th>
          </tr></thead>
          <tbody>${apps.map((a) => {
            const redirectUris = (a.redirectUris || []).map(escapeHtml);
            const logoutUris = (a.postLogoutRedirectUris || []).map(escapeHtml);
            const launchTypes = (a.launchTypes || []).map(escapeHtml);
            return `<tr>
              <td class="smart-app-name" data-label="Application"><strong>${escapeHtml(a.name)}</strong></td>
              <td data-label="App ID"><code class="smart-app-id">${escapeHtml(a.id)}</code></td>
              <td class="smart-app-urls" data-label="Authorization redirect URLs">${redirectUris.length ? redirectUris.join('<br>') : '<span class="muted">None configured</span>'}</td>
              <td class="smart-app-urls" data-label="Post-logout redirect URLs">${logoutUris.length ? logoutUris.join('<br>') : '<span class="muted">None configured</span>'}</td>
              <td data-label="Scopes">${(a.allowedScopes || []).length}</td>
              <td data-label="Launch modes">${launchTypes.length ? launchTypes.join('<br>') : '<span class="muted">None</span>'}</td>
              <td data-label="Status"><span class="smart-app-status ${a.enabled ? 'is-enabled' : 'is-disabled'}">${a.enabled ? 'Enabled' : 'Disabled'}</span></td>
              <td data-label="Actions"><div class="smart-app-row-actions">
                <button type="button" data-edit="${escapeHtml(a.id)}" class="secondary smart-app-action-btn" aria-label="Edit application" title="Edit application">
                  <svg class="smart-app-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>
                </button>
                <button type="button" data-delete="${escapeHtml(a.id)}" class="secondary smart-app-action-btn is-destructive" aria-label="Delete application" title="Delete application">
                  <svg class="smart-app-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>
                </button>
              </div></td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>`
      : `<p>${searchTerm ? 'No SMART applications match your search.' : 'No SMART applications registered yet.'}</p>`;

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
