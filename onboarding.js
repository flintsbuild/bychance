import { mountQuiz, resizePhoto } from './quiz.js';

const prompts = ['A perfect Sunday starts with…', 'Ask me about…', 'My most spontaneous decision was…', 'I could talk for hours about…'];
const genders = { woman: 'Woman', man: 'Man', nonbinary: 'Nonbinary' };
const discoveryPreferences = { men: 'Men', women: 'Women', everyone: 'Everyone' };
const identityFields = `
  <div class="ob-pair"><label>First name<input autocomplete="given-name" name="name" maxlength="35" required placeholder="First name"></label>
  <label>Age<input name="age" type="number" inputmode="numeric" min="18" max="120" step="1" required placeholder="18+"></label></div>
  <label>Username<span class="ob-handle"><span aria-hidden="true">@</span><input name="handle" minlength="3" maxlength="24" autocapitalize="none" autocomplete="username" spellcheck="false" pattern="[A-Za-z0-9_]{3,24}" required aria-describedby="ob-handle-help" placeholder="yourname"></span>
  <small id="ob-handle-help">3–24 letters, numbers or underscores.</small></label>`;

const profileFields = `
  <fieldset><legend>Profile photos</legend><p class="ob-hint">Add up to three. The first photo is your cover.</p>
  <div class="ob-photos"></div>
  <label class="ob-upload"><span aria-hidden="true">＋</span> Add photos<input type="file" name="pictures" accept="image/*" multiple aria-label="Add profile photos"></label><details class="ob-presets"><summary>Choose a demo portrait</summary><div class="ob-faces"></div></details></fieldset>
  <fieldset class="ob-preferences"><legend>Discovery preferences</legend></fieldset>
  <label>Where are you based?<input name="location" autocomplete="address-level2" required maxlength="60" placeholder="City or neighborhood"></label>
  <label>About me<textarea name="bio" required maxlength="160" rows="3" placeholder="What should someone know about you?"></textarea></label>
  <label>Interests<input name="interests" required maxlength="170" placeholder="Bookshops, climbing, live music"><small>Separate up to five interests with commas.</small></label>
  <label>Conversation prompt<select name="prompt"></select></label>
  <label>Your answer<textarea name="answer" required maxlength="160" rows="2" placeholder="Give someone a place to start."></textarea></label>`;

function createDraft(profile = {}) {
  const photos = (Array.isArray(profile.photos) ? profile.photos : []).filter(Boolean);
  if (profile.photo && !photos.includes(profile.photo)) photos.unshift(profile.photo);
  return {
    name: '', handle: '', age: '', location: '', bio: '', type: '', answer: '',
    ...profile,
    gender: Object.hasOwn(genders,profile.gender) ? profile.gender : '',
    showMe: Object.hasOwn(discoveryPreferences,profile.showMe) ? profile.showMe : '',
    photos:[...new Set(photos)].slice(0, 3),
    interests: Array.isArray(profile.interests) ? profile.interests.join(', ') : profile.interests || '',
    prompt: profile.prompt || prompts[0]
  };
}

function bindFields(form, draft) {
  for (const input of form.elements) {
    if (!input.name || input.type === 'file' || !(input.name in draft)) continue;
    input.value = draft[input.name];
    input.addEventListener('input', () => {
      input.setCustomValidity('');
      draft[input.name] = input.value;
    });
  }
}

function collect(form, draft) {
  for (const key of ['name', 'location', 'bio', 'answer']) {
    const input = form.elements.namedItem(key);
    if (input && !input.value.trim()) input.setCustomValidity('Please fill in this field.');
  }
  const interests = [...new Set(draft.interests.split(',').map(word => word.trim()).filter(Boolean))];
  const interestField = form.elements.namedItem('interests');
  if (interestField && (!interests.length || interests.length > 5 || interests.some(item => item.length > 32))) {
    interestField.setCustomValidity('Add one to five interests, up to 32 characters each.');
  }
  if (!form.reportValidity()) return null;
  return {
    ...draft, name:draft.name.trim(), handle:draft.handle.toLowerCase(), age:Number(draft.age),
    location:draft.location.trim(), bio:draft.bio.trim(), answer:draft.answer.trim(), interests,
    photos:[...draft.photos], photo:draft.photos[0] || ''
  };
}

function page(container, options, mode) {
  const editing = mode === 'edit';
  const demoSetup = mode === 'demo';
  const standaloneProfile = editing || demoSetup;
  const complete = demoSetup ? options.onCreate : editing ? options.onSave : options.onComplete;
  let account = options.initialAccount || null;
  let lastEmail = '';
  const draft = createDraft((standaloneProfile ? options.profile : options.initialProfile || account?.profile) || {});
  const root = document.createElement('section');
  root.className = demoSetup ? 'bc-onboard ob-demo-setup' : 'bc-onboard';
  container.replaceChildren(root);
  let busy = false;
  let cancelled = false;
  let quizCleanup;

  function heading(title, detail, label, back) {
    root.innerHTML = '<div class="ob-top"><button class="ob-back" type="button" aria-label="Go back">←</button><span></span></div><header class="ob-intro"><h1 tabindex="-1"></h1><p></p></header><form class="ob-form"></form>';
    root.classList.remove('ob-auth-screen');
    root.querySelector('.ob-top span').textContent = label;
    const backButton = root.querySelector('.ob-back');
    backButton.hidden = !back;
    backButton.onclick = () => { if (!busy) back?.(); };
    root.querySelector('h1').textContent = title;
    root.querySelector('.ob-intro p').textContent = detail;
    root.querySelector('h1').focus({preventScroll:true});
    return root.querySelector('form');
  }

  function addActions(form, label, action) {
    const status = document.createElement('p');
    status.className = 'ob-error';
    status.setAttribute('role', 'alert');
    const submit = document.createElement('button');
    submit.className = 'ob-primary';
    submit.type = 'submit';
    submit.textContent = label;
    form.append(status, submit);
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || cancelled) return;
      const profile = collect(form, draft);
      if (!profile) return;
      busy = submit.disabled = true;
      status.textContent = '';
      try { await action(profile); }
      catch (error) { status.textContent = error?.message || 'Couldn’t save your profile. Please try again.'; }
      finally { busy = submit.disabled = false; }
    };
  }

  function authenticate(mode = 'signup', notice = '') {
    const signingIn = mode === 'signin';
    const deviceOnly = options.accountStore?.supportsEmail === false;
    const form = heading(signingIn ? 'Welcome back.' : 'Join By Chance.',
      signingIn ? 'Sign in to see your matches and pick up where you left off.' : 'Create an account to keep your profile and matches across devices.',
      signingIn ? 'Sign in' : 'Create an account', options.onCancel);
    form.innerHTML = `
      <div class="ob-auth-art" aria-hidden="true"><img src="/images/dice.webp" alt=""></div>
      <label>Email<input type="email" name="email" autocomplete="email" autocapitalize="none" spellcheck="false" required placeholder="you@example.com"></label>
      <label>Password<input type="password" name="password" required></label>
      <p class="ob-notice" role="status"></p>
      <p class="ob-error" role="alert"></p>
      <button class="ob-primary" type="submit"></button>
      <div class="ob-auth-switch"><span></span> <button type="button" class="ob-text" data-switch></button></div>
      <button class="ob-guest" type="button" data-guest>Continue as a guest</button>
      <small class="ob-guest-note">Guest profiles stay in this browser.</small>`;
    root.classList.add('ob-auth-screen');
    root.querySelector('.ob-intro').before(form.querySelector('.ob-auth-art'));
    form.elements.email.value = lastEmail;
    form.elements.password.autocomplete = signingIn ? 'current-password' : 'new-password';
    if (!signingIn) form.elements.password.minLength = 6;
    form.elements.password.placeholder = signingIn ? 'Enter your password' : 'At least 6 characters';
    form.querySelector('.ob-notice').textContent = notice;
    form.querySelector('[type="submit"]').textContent = signingIn ? 'Sign in' : 'Create account';
    form.querySelector('.ob-auth-switch span').textContent = signingIn ? 'New to By Chance?' : 'Already have an account?';
    const switcher = form.querySelector('[data-switch]');
    switcher.textContent = signingIn ? 'Create an account' : 'Sign in';
    switcher.onclick = () => {
      lastEmail = form.elements.email.value.trim();
      authenticate(signingIn ? 'signup' : 'signin');
    };
    async function run(guest) {
      if (busy || cancelled) return;
      busy = true;
      const buttons = [...form.querySelectorAll('button')];
      buttons.forEach(button => { button.disabled = true; });
      const error = form.querySelector('.ob-error');
      error.textContent = '';
      try {
        if (!options.accountStore) throw new Error('Account services are unavailable. Please try again.');
        if (guest) {
          account = await options.accountStore.enterDemo();
        } else {
          lastEmail = form.elements.email.value.trim();
          const password = form.elements.password.value;
          if (signingIn) {
            account = await options.accountStore.signIn(lastEmail, password);
          } else {
            const result = await options.accountStore.signUp(lastEmail, password);
            if (cancelled) return;
            if (result.needsConfirmation) {
              authenticate('signin', 'Check your email to confirm your account, then sign in here.');
              return;
            }
            account = result.account;
          }
        }
        if (cancelled) return;
        if (account?.profile?.type && options.onResume) {
          await options.onResume(account);
        } else {
          if (account?.profile) Object.assign(draft, createDraft(account.profile));
          identity();
        }
      } catch (err) { error.textContent = err?.message || 'Couldn’t open your account. Try again.'; }
      finally { busy = false; buttons.forEach(button => { button.disabled = false; }); }
    }
    if (deviceOnly) {
      root.querySelector('.ob-intro p').textContent = 'Create a guest profile for this browser to meet your next introduction.';
      form.querySelectorAll('input').forEach(input => { input.disabled = true; input.closest('label').hidden = true; });
      form.querySelector('.ob-auth-switch').hidden = true;
      form.querySelector('[data-guest]').hidden = true;
    }
    form.onsubmit = event => { event.preventDefault(); void run(deviceOnly); };
    form.querySelector('[data-guest]').onclick = () => run(true);
  }

  function identity() {
    const form = heading('What should we call you?', 'Choose the name and username people will see on your profile.', 'Your account', options.onCancel);
    form.innerHTML = identityFields;
    bindFields(form, draft);
    addActions(form, 'Continue to profile', async profile => {
      await options.onAccount?.(profile, account);
      if (!cancelled) details();
    });
  }

  function quiz() {
    quizCleanup = mountQuiz(root, {
      onCancel:() => { quizCleanup?.(); if (!cancelled) details(); },
      finishLabel:demoSetup ? 'Create profile' : editing ? 'Save profile' : 'Start discovering',
      onType:async type => {
        if (cancelled) return;
        draft.type = type;
        const profile = {
          ...draft, age:Number(draft.age), handle:draft.handle.toLowerCase(), photo:draft.photos[0] || '',
          photos:[...draft.photos], interests:[...new Set(draft.interests.split(',').map(item => item.trim()).filter(Boolean))]
        };
        await complete?.(profile, account);
      }
    });
    root.scrollIntoView({block:'start'});
  }

  let preferenceChosen = Boolean(draft.showMe);
  function preferenceFields(form) {
    const group = form.querySelector('.ob-preferences');
    if (standaloneProfile && options.lockPreferences) {
      const facts = document.createElement('p');
      facts.className = 'ob-fixed-preferences';
      facts.textContent = (genders[draft.gender] || 'Gender unspecified') + ' · Discovering ' +
        (discoveryPreferences[draft.showMe]?.toLowerCase() || 'an unspecified group');
      group.append(facts);
      return;
    }

    function addChoice(name, labelText, choices, placeholder) {
      const label = document.createElement('label');
      label.textContent = labelText;
      const select = document.createElement('select');
      select.name = name;
      select.required = true;
      select.add(new Option(placeholder,''));
      for (const [value,text] of Object.entries(choices)) select.add(new Option(text,value));
      label.append(select);
      group.append(label);
      return select;
    }
    const gender = addChoice('gender','My gender',genders,'Choose your gender');
    const showMe = addChoice('showMe','Show me',discoveryPreferences,'Choose who to meet');
    if (editing && (!draft.gender || !draft.showMe)) {
      const hint = document.createElement('p');
      hint.className = 'ob-hint';
      hint.textContent = 'Complete these preferences to choose who appears in Discover.';
      group.append(hint);
    }
    showMe.addEventListener('change', () => { preferenceChosen = Boolean(showMe.value); });
    gender.addEventListener('change', () => {
      if (preferenceChosen) return;
      showMe.value = ({woman:'men', man:'women'})[gender.value] || '';
      draft.showMe = showMe.value;
    });
  }

  function details() {
    const form = demoSetup
      ? heading('Create your profile.', 'Use this demo profile as it is, or change the details before you meet someone.', 'Two-person demo', options.onCancel)
      : heading(editing ? 'Edit your profile.' : 'Make it yours.',
        editing ? 'Choose what appears on your profile.' : 'Add your photos and a few things someone could ask you about.',
        editing ? 'Profile' : 'Your profile', editing ? options.onCancel : identity);
    form.innerHTML = (editing ? identityFields : '') + profileFields;
    if (demoSetup) form.querySelector('fieldset').insertAdjacentHTML('afterend',identityFields);
    preferenceFields(form);
    const prompt = form.elements.prompt;
    for (const text of new Set([...prompts, draft.prompt])) prompt.add(new Option(text,text));
    bindFields(form, draft);

    if (standaloneProfile) {
      const retake = document.createElement('button');
      retake.type = 'submit';
      retake.name = 'retake';
      retake.className = 'ob-text';
      retake.textContent = 'Update quiz answers';
      form.append(retake);
    }

    const actionLabel = demoSetup ? 'Create profile' : editing ? 'Save changes' : 'Take the quiz';
    addActions(form, actionLabel, async profile => {
      if (standaloneProfile) {
        await complete?.(profile);
      } else {
        // Keep drafts editable when the quiz back button returns here.
        Object.assign(draft,profile,{interests:profile.interests.join(', ')});
        quiz();
      }
    });
    if (standaloneProfile) {
      const normalSubmit = form.onsubmit;
      form.onsubmit = event => {
        if (event.submitter?.name !== 'retake') return normalSubmit(event);
        event.preventDefault();
        if (busy || cancelled) return;
        const profile = collect(form, draft);
        if (!profile) return;
        Object.assign(draft,profile,{interests:profile.interests.join(', ')});
        quiz();
      };
    }

    const upload = form.querySelector('.ob-upload');
    const input = form.elements.pictures;
    const status = form.querySelector('.ob-error');
    function showPhotos() {
      const list = form.querySelector('.ob-photos');
      list.replaceChildren();
      draft.photos.forEach((photo, index) => {
        const entry = document.createElement('div');
        entry.className = 'ob-photo';
        const img = new Image();
        img.alt = 'Profile photo ' + (index+1);
        img.src = photo;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'ob-remove';
        remove.textContent = '×';
        remove.setAttribute('aria-label','Remove photo ' + (index+1));
        remove.onclick = () => { if (!busy) { draft.photos.splice(index,1); showPhotos(); } };
        const cover = document.createElement(index === 0 ? 'span' : 'button');
        cover.className = 'ob-cover';
        cover.textContent = index === 0 ? 'Cover' : 'Make cover';
        if (index > 0) {
          cover.type = 'button';
          cover.onclick = () => {
            if (busy) return;
            draft.photos.unshift(...draft.photos.splice(index,1));
            showPhotos();
          };
        }
        entry.append(img,remove,cover);
        list.append(entry);
      });
      upload.hidden = draft.photos.length >= 3;
      form.querySelector('.ob-presets').hidden = upload.hidden;
    }
    const presets = form.querySelector('.ob-presets');
    for (let i = 1; i <= 6; i++) {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.setAttribute('aria-label', 'Use demo portrait ' + i);
      const img = new Image();
      img.alt = '';
      img.src = '/images/portrait-' + i + '.jpg';
      choice.append(img);
      choice.onclick = () => {
        if (busy) return;
        const path = img.getAttribute('src');
        if (draft.photos.includes(path)) {
          status.textContent = 'That portrait is already in your profile.';
        } else if (draft.photos.length < 3) {
          draft.photos.push(path);
          status.textContent = '';
          showPhotos();
          presets.open = false;
        }
      };
      presets.querySelector('.ob-faces').append(choice);
    }
    showPhotos();
    input.onchange = async () => {
      if (busy || !input.files.length) return;
      const files = Array.from(input.files);
      input.value = '';
      if (files.length > 3 - draft.photos.length) {
        status.textContent = 'Choose up to three photos in total.';
        return;
      }
      busy = input.disabled = true;
      const buttons = [...form.querySelectorAll('button')];
      buttons.forEach(button => { button.disabled = true; });
      status.textContent = 'Preparing photos…';
      try {
        const additions = [];
        for (const file of files) additions.push(await resizePhoto(file));
        if (cancelled) return;
        draft.photos.push(...additions);
        showPhotos();
        status.textContent = '';
      } catch (error) {
        status.textContent = error instanceof DOMException ? 'Choose a JPG or PNG photo this browser can open.' : error.message;
      } finally {
        busy = input.disabled = false;
        buttons.forEach(button => { button.disabled = false; });
      }
    };
    root.scrollIntoView({block:'start'});
  }

  if (standaloneProfile) details();
  else if (account?.profile?.type && options.onResume) {
    Promise.resolve().then(() => { if (!cancelled) return options.onResume(account); }).catch(error => {
      if (!cancelled) authenticate('signin',error?.message || 'Please sign in again.');
    });
  }
  else if (account) identity();
  else authenticate();
  return () => { cancelled = true; quizCleanup?.(); root.remove(); };
}

export function mountOnboarding(container, options = {}) {
  return page(container, options, 'signup');
}

export function mountProfileEditor(container, options = {}) {
  return page(container, options, 'edit');
}

export function mountDemoProfileSetup(container, {lockPreferences = true, ...options} = {}) {
  return page(container, {...options, lockPreferences}, 'demo');
}
