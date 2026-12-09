(async () => {
  const form = document.getElementById('smartForm');
  const message = document.getElementById('smartMessage');
  const endpoint = '/api/client-admin/smart-config';
  const scopeOptions = document.getElementById('smartScopeOptions');
  const scopeSearch = document.getElementById('smartScopeSearch');
  const scopeCount = document.getElementById('smartScopeCount');
  const showSelectedScopes = document.getElementById('showSelectedScopes');
  const expandAllScopes = document.getElementById('expandAllScopes');
  const collapseAllScopes = document.getElementById('collapseAllScopes');

  function filterScopes() {
    if (!scopeOptions) return;
    const query = String(scopeSearch?.value || '')
      .trim()
      .toLocaleLowerCase();
    const terms = query.split(/\s+/).filter(Boolean);
    const selectedOnly = Boolean(showSelectedScopes?.checked);
    const labels = [...scopeOptions.querySelectorAll('label[data-scope]')];
    let visible = 0;

    labels.forEach((label) => {
      const scope = (label.dataset.scope || '').toLocaleLowerCase();
      const checkbox = label.querySelector('input[type="checkbox"]');
      const matches =
        terms.every((term) => scope.includes(term)) &&
        (!selectedOnly || Boolean(checkbox?.checked));
      label.hidden = !matches;
      if (matches) visible += 1;
    });

    scopeOptions
      .querySelectorAll('[data-scope-category]')
      .forEach((category) => {
        const categoryVisible = category.querySelectorAll(
          'label[data-scope]:not([hidden])',
        ).length;
        category.hidden = categoryVisible === 0;
        const count = category.querySelector('[data-category-count]');
        if (count) count.textContent = String(categoryVisible);
        // During a search, open only categories containing matches so results are immediately visible.
        if (query && categoryVisible > 0) setCategoryExpanded(category, true);
      });

    if (scopeCount) {
      const selectedCount = labels.filter(
        (label) => label.querySelector('input[type="checkbox"]')?.checked,
      ).length;
      scopeCount.textContent = selectedOnly
        ? `${visible} selected shown (${selectedCount} selected)`
        : query
          ? `${visible} of ${labels.length} scopes shown`
          : `${labels.length} scopes available · ${selectedCount} selected`;
    }

    let empty = scopeOptions.querySelector('[data-no-scope-results]');
    if (visible === 0 && query) {
      if (!empty) {
        empty = document.createElement('p');
        empty.dataset.noScopeResults = 'true';
        empty.className = 'scope-no-results';
        empty.textContent = 'No scopes match your search.';
        scopeOptions.appendChild(empty);
      }
    } else if (empty) {
      empty.remove();
    }
  }

  function setCategoryExpanded(category, expanded) {
    const trigger = category.querySelector('[data-category-toggle]');
    const panel = category.querySelector('[data-category-panel]');
    if (!trigger || !panel) return;
    trigger.setAttribute('aria-expanded', String(expanded));
    category.classList.toggle('is-expanded', expanded);
    panel.hidden = !expanded;
  }

  function getScopeCategory(scope) {
    if (
      scope === 'openid' ||
      scope === 'fhirUser' ||
      scope === 'offline_access' ||
      scope === 'launch' ||
      scope.startsWith('launch/')
    ) {
      return 'Launch & identity';
    }
    if (scope.startsWith('patient/')) return 'Patient context';
    if (scope.startsWith('user/')) return 'User context';
    if (scope.startsWith('system/')) return 'System context';
    return 'Other scopes';
  }

  function renderScopeCatalogue(scopes, selectedScopes) {
    const categories = [
      [
        'Launch & identity',
        'SMART launch context and OpenID Connect identity scopes.',
      ],
      [
        'Patient context',
        'FHIR access limited to the selected patient context.',
      ],
      [
        'User context',
        'FHIR access performed on behalf of the authenticated user.',
      ],
      ['System context', 'FHIR access performed by the backend system.'],
      ['Other scopes', 'Additional scopes in the provider catalogue.'],
    ];
    const grouped = new Map(categories.map(([name]) => [name, []]));

    scopes.forEach((scope) => grouped.get(getScopeCategory(scope)).push(scope));

    scopeOptions.innerHTML = categories
      .map(([name, description]) => {
        const entries = grouped.get(name);
        if (!entries.length) return '';
        const safeName = name
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;');
        const safeDescription = description
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;');
        const options = entries
          .map((scope) => {
            const safeScope = scope
              .replaceAll('&', '&amp;')
              .replaceAll('<', '&lt;')
              .replaceAll('>', '&gt;')
              .replaceAll('"', '&quot;')
              .replaceAll("'", '&#39;');
            return `<label data-scope="${safeScope}"><input type="checkbox" name="allowedScopes" value="${safeScope}" ${selectedScopes.includes(scope) ? 'checked' : ''}> <span>${safeScope}</span></label>`;
          })
          .join('');
        return `<section class="scope-category" data-scope-category><button type="button" class="scope-category-toggle" data-category-toggle aria-expanded="false"><span class="scope-category-heading-copy"><strong>${safeName}</strong><small>${safeDescription}</small></span><span class="scope-category-meta"><span data-category-count>${entries.length}</span><span class="scope-category-chevron" aria-hidden="true">⌄</span></span></button><div class="scope-category-options" data-category-panel hidden>${options}</div></section>`;
      })
      .join('');
  }

  scopeOptions?.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-category-toggle]');
    if (!trigger || !scopeOptions.contains(trigger)) return;
    const category = trigger.closest('[data-scope-category]');
    const expanded = trigger.getAttribute('aria-expanded') !== 'true';
    setCategoryExpanded(category, expanded);
  });

  scopeSearch?.addEventListener('input', filterScopes);
  scopeSearch?.addEventListener('search', filterScopes);
  showSelectedScopes?.addEventListener('change', filterScopes);
  scopeOptions?.addEventListener('change', (event) => {
    if (event.target.matches('input[type="checkbox"][name="allowedScopes"]'))
      filterScopes();
  });
  expandAllScopes?.addEventListener('click', () => {
    scopeOptions
      ?.querySelectorAll('[data-scope-category]:not([hidden])')
      .forEach((category) => setCategoryExpanded(category, true));
  });
  collapseAllScopes?.addEventListener('click', () => {
    scopeOptions
      ?.querySelectorAll('[data-scope-category]')
      .forEach((category) => setCategoryExpanded(category, false));
  });

  async function load() {
    message.textContent = 'Loading SMART configuration…';
    const response = await ClientAdmin.api(endpoint);
    if (!response || !response.ok) {
      message.textContent = 'Unable to load SMART configuration.';
      return;
    }
    const config = await response.json();
    const catalogueResponse = await ClientAdmin.api(`${endpoint}/catalogue`);
    if (!catalogueResponse || !catalogueResponse.ok) {
      message.textContent = 'Unable to load the SMART scope catalogue.';
      return;
    }
    const catalogue = await catalogueResponse.json();
    const supportedScopes = [
      ...new Set(
        (catalogue.scopes || [])
          .filter((scope) => typeof scope === 'string' && scope.trim())
          .map((scope) => scope.trim()),
      ),
    ];
    const selectedScopes = config?.allowedScopes || [];

    renderScopeCatalogue(supportedScopes, selectedScopes);
    filterScopes();
    form.elements.enabled.checked = Boolean(config?.enabled);
    form.querySelectorAll('[name="launchTypes"]').forEach((input) => {
      input.checked = (config?.launchTypes || []).includes(input.value);
    });
    form.elements.fhirAudience.value = config?.fhirAudience || '';
    message.textContent = config.configured
      ? config.enabled
        ? 'SMART is enabled.'
        : 'SMART is currently disabled. Your configuration is retained.'
      : 'SMART has not been configured for this client yet.';
  }

  document.getElementById('reloadSmart').addEventListener('click', load);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const response = await ClientAdmin.api(endpoint, {
      method: 'PATCH',
      body: JSON.stringify({
        enabled: data.get('enabled') === 'on',
        launchTypes: data.getAll('launchTypes'),
        allowedScopes: data.getAll('allowedScopes'),
        fhirAudience: String(data.get('fhirAudience') || '').trim() || null,
      }),
    });
    if (response && response.ok) {
      const config = await response.json();
      message.textContent = config.enabled
        ? 'SMART configuration saved and enabled.'
        : 'SMART configuration saved and disabled.';
    } else {
      message.textContent = 'Unable to save SMART configuration.';
    }
  });

  await load();
})();
