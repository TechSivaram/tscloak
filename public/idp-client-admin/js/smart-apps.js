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
  function renderApps() {
    list.innerHTML =
      apps
        .map(
          (a) =>
            `<article class="settings-section"><div class="section-heading"><div><h3>${escapeHtml(a.name)}</h3><p>App ID: <code>${a.id}</code></p></div><span>${a.enabled ? 'Enabled' : 'Disabled'}</span></div><p><strong>Redirect URLs</strong><br>${(a.redirectUris || []).map(escapeHtml).join('<br>')}</p><p><strong>Scopes:</strong> ${(a.allowedScopes || []).length} · <strong>Launch modes:</strong> ${(a.launchTypes || []).join(', ') || 'None'}</p><div class="settings-actions"><button type="button" data-edit="${a.id}" class="secondary">Edit</button><button type="button" data-delete="${a.id}" class="secondary">Delete</button></div></article>`,
        )
        .join('') || '<p>No SMART applications registered yet.</p>';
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
      apps = await json(api);
      renderApps();
      message.textContent = c.enabled
        ? ''
        : 'Enable SMART in SMART configuration before adding apps.';
      document.getElementById('newApp').disabled = !c.enabled;
    } catch (e) {
      message.textContent = e.message;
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
    const editId = e.target.dataset.edit,
      deleteId = e.target.dataset.delete;
    if (editId) edit(apps.find((a) => a.id === editId));
    if (deleteId && confirm('Delete this SMART application?')) {
      try {
        await json(`${api}/${deleteId}`, { method: 'DELETE' });
        await load();
      } catch (err) {
        message.textContent = err.message;
      }
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = new FormData(form);
    const body = {
      id: d.get('id') || undefined,
      name: String(d.get('name')).trim(),
      redirectUris: parseLines(d.get('redirectUris')),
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
