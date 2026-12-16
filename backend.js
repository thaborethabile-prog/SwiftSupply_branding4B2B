(() => {
  const BUCKET = 'swift-design-files';
  const MODEL_VERSION = 'swift-cup-uv-v1';
  const MINIMUM_ORDER = 20;
  const supabaseClient = window.supabase?.createClient && window.SWIFT_SUPABASE_URL && window.SWIFT_SUPABASE_PUBLISHABLE_KEY
    ? window.supabase.createClient(window.SWIFT_SUPABASE_URL, window.SWIFT_SUPABASE_PUBLISHABLE_KEY)
    : null;

  const accountButton = document.querySelector('#account-button');
  const accountDialog = document.querySelector('#account-dialog');
  const authView = document.querySelector('#auth-view');
  const accountView = document.querySelector('#account-view');
  const authForm = document.querySelector('#auth-form');
  const authStatus = document.querySelector('#auth-status');
  const orderDialog = document.querySelector('#order-dialog');
  const quoteStatus = document.querySelector('#quote-submit-status');
  const designSaveStatus = document.querySelector('#design-save-status');
  let currentUser = null;
  let profileData = {};
  let authMode = 'signin';
  let actionAfterAuth = null;
  let savedDesignId = null;
  let saveBusy = false;
  let quoteBusy = false;

  function setStatus(element, message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle('error', isError);
  }

  function setDesignSaved(saved) {
    designSaveStatus.innerHTML = `<span></span> ${saved ? 'Saved to account' : 'Not saved'}`;
    document.querySelector('#save-design').textContent = saved ? 'Save changes' : 'Save design';
  }

  function markDesignChanged() {
    setDesignSaved(false);
  }

  function updateAccountButton() {
    accountButton.innerHTML = currentUser ? 'My account <span aria-hidden="true">â†—</span>' : 'Sign in <span aria-hidden="true">â†—</span>';
  }

  function showAuth(mode = 'signin', action = null) {
    authMode = mode;
    actionAfterAuth = action;
    authView.hidden = false;
    accountView.hidden = true;
    document.querySelector('#auth-heading').textContent = mode === 'signup' ? 'Start your account.' : 'Welcome back.';
    document.querySelector('#auth-intro').textContent = action === 'quote'
      ? 'Sign in or create an account to save this design and request your bulk quote.'
      : 'Sign in to save designs and manage your team quotes.';
    document.querySelector('#auth-submit').innerHTML = `${mode === 'signup' ? 'Create account' : 'Sign in'} <span>â†’</span>`;
    document.querySelectorAll('[data-auth-mode]').forEach(button => button.classList.toggle('active', button.dataset.authMode === mode));
    document.querySelectorAll('.auth-extra').forEach(field => {
      field.hidden = mode !== 'signup';
      field.querySelector('input').required = mode === 'signup';
    });
    authForm.elements.password.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    setStatus(authStatus, action === 'quote'
      ? 'Your logo, mockup and quote request will be saved privately to your account.'
      : 'Your designs and artwork are private to your account.');
    if (!accountDialog.open) accountDialog.showModal();
  }

  async function openDashboard() {
    if (!currentUser) return showAuth();
    authView.hidden = true;
    accountView.hidden = false;
    document.querySelector('#account-email').textContent = currentUser.email || '';
    document.querySelector('#account-name').textContent = profileData.contact_name || currentUser.user_metadata?.contact_name || 'there';
    if (!accountDialog.open) accountDialog.showModal();
    await loadDashboard();
  }

  function openQuoteDialog() {
    const form = document.querySelector('#order-form');
    form.elements.company.value = profileData.company_name || currentUser?.user_metadata?.company_name || '';
    form.elements.contact_name.value = profileData.contact_name || currentUser?.user_metadata?.contact_name || '';
    form.elements.email.value = currentUser?.email || '';
    quoteStatus.textContent = 'Your design and quote request will be saved to your account.';
    if (!orderDialog.open) orderDialog.showModal();
  }

  function finishAuthentication() {
    const action = actionAfterAuth;
    actionAfterAuth = null;
    if (action === 'quote') {
      accountDialog.close();
      openQuoteDialog();
    } else if (action === 'save') {
      accountDialog.close();
      saveCurrentDesign(false).then(() => openDashboard()).catch(error => showToast(error.message || 'The design could not be saved.'));
    } else {
      openDashboard();
    }
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    if (!supabaseClient) return setStatus(authStatus, 'Account service is unavailable. Please reload the page and try again.', true);
    const form = new FormData(authForm);
    const email = String(form.get('email') || '').trim();
    const password = String(form.get('password') || '');
    const submit = document.querySelector('#auth-submit');
    submit.disabled = true;
    setStatus(authStatus, authMode === 'signup' ? 'Creating your accountâ€¦' : 'Signing inâ€¦');
    try {
      if (authMode === 'signup') {
        const contactName = String(form.get('contact_name') || '').trim();
        const companyName = String(form.get('company_name') || '').trim();
        const { data, error } = await supabaseClient.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${location.origin}${location.pathname}#studio`,
            data: { contact_name: contactName, company_name: companyName }
          }
        });
        if (error) throw error;
        if (!data.session) {
          setStatus(authStatus, 'Check your work email for a confirmation link. Once confirmed, sign in to continue.');
          return;
        }
        currentUser = data.user;
        profileData = { contact_name: contactName, company_name: companyName, email };
      } else {
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) throw error;
        currentUser = data.user;
      }
      updateAccountButton();
      finishAuthentication();
    } catch (error) {
      setStatus(authStatus, error.message || 'Could not sign in. Please check your details and try again.', true);
    } finally {
      submit.disabled = false;
    }
  }

  function makeCustomizationSnapshot() {
    return {
      finish_color: selectedColor,
      placement: selectedPlacement,
      secondary_placement: secondaryImage ? secondaryPlacement : null,
      logo_scale: logoScale,
      logo_size_control: Number(document.querySelector('#logo-size').value),
      has_secondary_artwork: !!secondaryImage,
      primary_artwork_name: primaryArtworkFile?.name || '',
      secondary_artwork_name: secondaryImage ? (secondaryArtworkFile?.name || '') : '',
      minimum_order: MINIMUM_ORDER
    };
  }

  function fileTypeExtension(type) {
    return type === 'image/jpeg' ? 'jpg' : type === 'image/webp' ? 'webp' : 'png';
  }

  async function registerPrivateFile({ designId, ownerId, slot, file, kind, side }) {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) {
      throw new Error('One of the artwork files is over 15 MB or is not a supported image.');
    }
    const storagePath = `${ownerId}/${designId}/${slot}`;
    const { error: uploadError } = await supabaseClient.storage.from(BUCKET).upload(storagePath, file, {
      contentType: file.type,
      cacheControl: '3600',
      upsert: true
    });
    if (uploadError) throw uploadError;

    const metadata = {
      design_id: designId,
      owner_id: ownerId,
      bucket_id: BUCKET,
      storage_path: storagePath,
      file_kind: kind,
      side,
      content_type: file.type,
      file_size_bytes: file.size
    };
    const { error: metadataError } = await supabaseClient.from('design_files')
      .upsert(metadata, { onConflict: 'storage_path' });
    if (metadataError) throw metadataError;
  }

  async function saveCurrentDesign(includeMockups = false) {
    if (!supabaseClient || !currentUser) throw new Error('Sign in before saving a design.');
    if (!primaryArtworkFile) throw new Error('Upload your company logo before saving this design.');
    if (saveBusy) throw new Error('A design save is already in progress.');
    saveBusy = true;
    const button = document.querySelector('#save-design');
    button.disabled = true;
    button.textContent = 'Savingâ€¦';
    try {
      const designId = savedDesignId || crypto.randomUUID();
      const customization = makeCustomizationSnapshot();
      const { error: designError } = await supabaseClient.from('designs').upsert({
        id: designId,
        owner_id: currentUser.id,
        product_id: 'everyday-ceramic-mug',
        product_name: 'Everyday ceramic mug',
        model_asset: 'cup-model.js',
        model_version: MODEL_VERSION,
        customization
      }, { onConflict: 'id' });
      if (designError) throw designError;
      savedDesignId = designId;
      await registerPrivateFile({ designId, ownerId: currentUser.id, slot: 'artwork-primary', file: primaryArtworkFile, kind: 'original_artwork', side: 'unspecified' });
      if (secondaryImage && secondaryArtworkFile) {
        await registerPrivateFile({ designId, ownerId: currentUser.id, slot: 'artwork-secondary', file: secondaryArtworkFile, kind: 'original_artwork', side: 'unspecified' });
      }
      if (includeMockups && modelLoaded && glbData) {
        const files = await generateMockupFiles(getExportViews());
        for (const item of files) {
          await registerPrivateFile({ designId, ownerId: currentUser.id, slot: `mockup-${item.side}`, file: item.blob, kind: 'mockup_png', side: item.side });
        }
      }
      setDesignSaved(true);
      return { id: designId, customization };
    } finally {
      button.disabled = false;
      button.textContent = savedDesignId ? 'Save changes' : 'Save design';
      saveBusy = false;
      updateExportControls();
    }
  }

  async function loadDashboard() {
    if (!currentUser || !supabaseClient) return;
    const lists = [
      supabaseClient.from('profiles').select('company_name,contact_name,email').eq('id', currentUser.id).maybeSingle(),
      supabaseClient.from('designs').select('id,product_name,customization,updated_at').order('updated_at', { ascending: false }),
      supabaseClient.from('quote_requests').select('id,quote_reference,status,total_amount,currency,requested_at').order('requested_at', { ascending: false }),
      supabaseClient.from('orders').select('id,order_number,status,created_at').order('created_at', { ascending: false })
    ];
    const [profileResult, designResult, quoteResult, orderResult] = await Promise.all(lists);
    profileData = profileResult.data || profileData;
    document.querySelector('#profile-form').elements.contact_name.value = profileData.contact_name || currentUser.user_metadata?.contact_name || '';
    document.querySelector('#profile-form').elements.company_name.value = profileData.company_name || currentUser.user_metadata?.company_name || '';
    document.querySelector('#account-name').textContent = profileData.contact_name || currentUser.user_metadata?.contact_name || 'there';
    renderAccountList('#saved-designs', designResult, design => `
      <div class="account-card"><div class="account-card-copy"><strong>${escapeHTML(design.product_name)}</strong><small>Saved ${formatDate(design.updated_at)}</small></div><button type="button" data-open-design="${escapeHTML(design.id)}">Open</button></div>`);
    renderAccountList('#quote-history', quoteResult, quote => `
      <div class="account-card"><div class="account-card-copy"><strong>${escapeHTML(quote.quote_reference)} <span class="quote-status">${escapeHTML(quote.status.replaceAll('_', ' '))}</span></strong><small>Requested ${formatDate(quote.requested_at)}${quote.total_amount == null ? ' Â· Pricing to be confirmed' : ` Â· ${escapeHTML(quote.currency)} ${Number(quote.total_amount).toLocaleString('en-ZA')}`}</small></div>${quote.status === 'issued' ? `<button type="button" data-accept-quote="${escapeHTML(quote.id)}">Accept quote</button>` : ''}</div>`);
    renderAccountList('#order-history', orderResult, order => `
      <div class="account-card"><div class="account-card-copy"><strong>${escapeHTML(order.order_number)}</strong><small>${escapeHTML(order.status.replaceAll('_', ' '))} Â· ${formatDate(order.created_at)}</small></div></div>`);
  }

  function formatDate(value) {
    if (!value) return 'just now';
    return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium' }).format(new Date(value));
  }

  function renderAccountList(selector, result, renderRow) {
    const target = document.querySelector(selector);
    if (result.error) {
      target.innerHTML = '<p class="empty-list">Could not load this section right now.</p>';
      return;
    }
    const rows = result.data || [];
    target.innerHTML = rows.length ? rows.map(renderRow).join('') : '<p class="empty-list">Nothing here yet.</p>';
  }

  async function updateProfile(event) {
    event.preventDefault();
    if (!currentUser) return;
    const form = new FormData(event.currentTarget);
    const companyName = String(form.get('company_name') || '').trim();
    const contactName = String(form.get('contact_name') || '').trim();
    const status = document.querySelector('#profile-status');
    const { error } = await supabaseClient.from('profiles').update({ company_name: companyName, contact_name: contactName }).eq('id', currentUser.id);
    if (error) return setStatus(status, error.message, true);
    profileData = { ...profileData, company_name: companyName, contact_name: contactName };
    document.querySelector('#account-name').textContent = contactName || 'there';
    setStatus(status, 'Company details saved.');
  }

  async function openSavedDesign(designId) {
    if (!currentUser) return;
    const { data: design, error } = await supabaseClient.from('designs').select('*').eq('id', designId).single();
    if (error) return showToast('That saved design could not be opened.');
    const { data: files, error: filesError } = await supabaseClient.from('design_files').select('storage_path,content_type,file_kind').eq('design_id', designId).eq('file_kind', 'original_artwork');
    if (filesError) return showToast('The saved artwork could not be loaded.');
    try {
      const getFile = async slot => {
        const saved = files.find(item => item.storage_path.endsWith(`/${slot}`));
        if (!saved) return null;
        const { data, error: downloadError } = await supabaseClient.storage.from(BUCKET).download(saved.storage_path);
        if (downloadError) throw downloadError;
        const extension = fileTypeExtension(saved.content_type);
        return new File([data], `${slot}.${extension}`, { type: saved.content_type });
      };
      const primary = await getFile('artwork-primary');
      const secondary = design.customization?.has_secondary_artwork ? await getFile('artwork-secondary') : null;
      if (!primary) throw new Error('Primary artwork is missing.');
      selectedPlacement = design.customization?.placement || 'front';
      secondaryPlacement = design.customization?.secondary_placement || 'back';
      selectedColor = design.customization?.finish_color || '#ffffff';
      logoScale = Number(design.customization?.logo_scale) || 1;
      const sizeControl = Number(design.customization?.logo_size_control) || 100;
      document.querySelector('#logo-size').value = sizeControl;
      document.querySelector('#size-value').textContent = sizeControl < 83 ? 'Small' : sizeControl > 112 ? 'Large' : 'Medium';
      document.querySelectorAll('.swatch').forEach(button => button.classList.toggle('selected', button.dataset.color === 'white'));
      updatePlacementControls();
      await setPrimaryArtwork(primary);
      if (secondary) {
        secondaryArtworkFile = secondary;
        secondaryImage = await decodeArtwork(secondary);
        document.querySelector('#second-design-name').textContent = secondary.name;
        document.querySelector('#second-upload-title').textContent = 'Replace second design';
        document.querySelector('#second-upload-hint').textContent = secondary.name;
        document.querySelector('#second-design-panel').hidden = false;
      } else {
        secondaryImage = null;
        secondaryArtworkFile = null;
        document.querySelector('#second-design-panel').hidden = true;
      }
      updatePlacementControls();
      updateExportControls();
      cupModel.cameraOrbit = `${placementAngles[selectedPlacement]}deg 75deg 2.2m`;
      scheduleTexture();
      savedDesignId = design.id;
      setDesignSaved(true);
      accountDialog.close();
      showToast('Saved design loaded into the mug studio.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      showToast(error.message || 'The saved artwork could not be loaded.');
    }
  }

  async function acceptQuote(quoteId) {
    const { error } = await supabaseClient.rpc('accept_swift_quote', { p_quote_id: quoteId });
    if (error) return showToast(error.message || 'This quote could not be accepted.');
    showToast('Quote accepted. Your order is now in your account.');
    await loadDashboard();
  }

  function startQuoteRequest() {
    if (!primaryArtworkFile) return showToast('Upload your company logo before requesting a quote.');
    if (!currentUser) return showAuth('signin', 'quote');
    openQuoteDialog();
  }

  async function submitQuoteRequest(event) {
    event.preventDefault();
    if (!currentUser || !supabaseClient) return showAuth('signin', 'quote');
    if (!primaryArtworkFile) return setStatus(quoteStatus, 'Upload your company logo before requesting a quote.', true);
    const form = new FormData(event.currentTarget);
    const companyName = String(form.get('company') || '').trim();
    const contactName = String(form.get('contact_name') || '').trim();
    const email = String(form.get('email') || '').trim();
    const quantity = Math.max(MINIMUM_ORDER, Number(form.get('quantity')) || MINIMUM_ORDER);
    if (quantity < MINIMUM_ORDER) return setStatus(quoteStatus, `The minimum order is ${MINIMUM_ORDER} mugs.`, true);
    const submit = event.currentTarget.querySelector('.submit-order');
    if (quoteBusy) return;
    quoteBusy = true;
    submit.disabled = true;
    setStatus(quoteStatus, 'Saving your design and rendering the print viewsâ€¦');
    try {
      const design = await saveCurrentDesign(true);
      const { data: quoteResult, error: quoteError } = await supabaseClient.rpc('create_swift_quote_request', {
        p_company_name: companyName,
        p_contact_name: contactName,
        p_email: email,
        p_quantity: quantity,
        p_design_id: design.id,
        p_customization: design.customization
      });
      if (quoteError) throw quoteError;
      const quote = Array.isArray(quoteResult) ? quoteResult[0] : quoteResult;
      if (!quote?.id || !quote?.quote_reference) throw new Error('The quote was saved, but no reference was returned.');
      await supabaseClient.from('profiles').update({ company_name: companyName, contact_name: contactName }).eq('id', currentUser.id);
      profileData = { ...profileData, company_name: companyName, contact_name: contactName };
      savedDesignId = null;
      setDesignSaved(false);
      orderDialog.close();
      showToast(`Quote request ${quote.quote_reference} has been saved to your account.`);
    } catch (error) {
      setStatus(quoteStatus, error.message || 'The quote could not be saved. Please try again.', true);
    } finally {
      quoteBusy = false;
      submit.disabled = false;
      updateEstimate();
    }
  }

  document.querySelector('#save-design').addEventListener('click', () => {
    if (!currentUser) return showAuth('signin', 'save');
    saveCurrentDesign(false).then(() => showToast('Design saved to your account.')).catch(error => showToast(error.message || 'The design could not be saved.'));
  });
  accountButton.addEventListener('click', () => currentUser ? openDashboard() : showAuth());
  document.querySelector('#close-account-dialog').addEventListener('click', () => accountDialog.close());
  document.querySelectorAll('[data-auth-mode]').forEach(button => button.addEventListener('click', () => showAuth(button.dataset.authMode, actionAfterAuth)));
  authForm.addEventListener('submit', handleAuthSubmit);
  document.querySelector('#profile-form').addEventListener('submit', updateProfile);
  document.querySelector('#sign-out').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    currentUser = null;
    profileData = {};
    savedDesignId = null;
    setDesignSaved(false);
    updateAccountButton();
    accountDialog.close();
    showToast('You have signed out.');
  });
  document.querySelector('#saved-designs').addEventListener('click', event => {
    const button = event.target.closest('[data-open-design]');
    if (button) openSavedDesign(button.dataset.openDesign);
  });
  document.querySelector('#quote-history').addEventListener('click', event => {
    const button = event.target.closest('[data-accept-quote]');
    if (button) acceptQuote(button.dataset.acceptQuote);
  });

  if (supabaseClient) {
    supabaseClient.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user || null;
      updateAccountButton();
    });
    supabaseClient.auth.getSession().then(({ data }) => {
      currentUser = data.session?.user || null;
      updateAccountButton();
    });
  } else {
    setStatus(authStatus, 'Account service could not be loaded. Check the connection and reload.', true);
  }

  window.SwiftBackend = { markDesignChanged, startQuoteRequest, submitQuoteRequest, openDashboard };
})();

