(async () => {
  const form = document.getElementById('smartForm');
  const message = document.getElementById('smartMessage');
  const endpoint = '/api/client-admin/smart-config';
  const parseList = value => String(value || '').split(/\r?\n|,|\s+/).map(v => v.trim()).filter(Boolean);
  const scopeOptions = document.getElementById('smartScopeOptions');
  let supportedScopes = [];

  async function load() {
    message.textContent = 'Loading SMART configuration…';
    const response = await ClientAdmin.api(endpoint);
    if (!response || !response.ok) { message.textContent = 'Unable to load SMART configuration.'; return; }
    const config = await response.json();
    const catalogueResponse = await ClientAdmin.api(`${endpoint}/catalogue`);
    if (!catalogueResponse || !catalogueResponse.ok) { message.textContent = 'Unable to load the SMART scope catalogue.'; return; }
    const catalogue = await catalogueResponse.json();
    supportedScopes = catalogue.scopes || [];
    const selectedScopes = config?.allowedScopes || [];
    scopeOptions.innerHTML = supportedScopes.map(scope => `<label><input type=\"checkbox\" name=\"allowedScopes\" value=\"${scope.replaceAll('&', '&amp;').replaceAll('\"', '&quot;')}\" ${selectedScopes.includes(scope) ? 'checked' : ''}> ${scope}</label>`).join('');
    form.elements.enabled.checked = Boolean(config?.enabled);
    form.querySelectorAll('[name="launchTypes"]').forEach(input => {
      input.checked = (config?.launchTypes || []).includes(input.value);
    });
    form.elements.redirectUris.value = (config?.redirectUris || []).join('\n');
    form.elements.fhirAudience.value = config?.fhirAudience || '';
    message.textContent = config.configured ? (config.enabled ? 'SMART is enabled.' : 'SMART is currently disabled. Your configuration is retained.') : 'SMART has not been configured for this client yet.';
  }

  document.getElementById('reloadSmart').addEventListener('click', load);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    const response = await ClientAdmin.api(endpoint, {
      method: 'PATCH',
      body: JSON.stringify({
        enabled: data.get('enabled') === 'on',
        redirectUris: parseList(data.get('redirectUris')),
        launchTypes: data.getAll('launchTypes'),
        allowedScopes: data.getAll('allowedScopes'),
        fhirAudience: String(data.get('fhirAudience') || '').trim() || null,
      }),
    });
    if (response && response.ok) {
      const config = await response.json();
      message.textContent = config.enabled ? 'SMART configuration saved and enabled.' : 'SMART configuration saved and disabled.';
    } else {
      message.textContent = 'Unable to save SMART configuration.';
    }
  });

  await load();
})();
