const QUESTIONS = [
  { ask: 'You arrive at a party. What feels natural?', choices: [['E', 'Introduce myself to someone new'], ['I', 'Find one person for a real conversation']] },
  { ask: 'Someone suggests a weekend away. What comes to mind?', choices: [['S', 'The little café I’ve been wanting to try'], ['N', 'All the possibilities of a new place']] },
  { ask: 'A friend comes to you with a dilemma. You start by…', choices: [['F', 'Asking how they’re feeling'], ['T', 'Helping them untangle the options']] },
  { ask: 'Your ideal Saturday starts with…', choices: [['J', 'A plan I’m looking forward to'], ['P', 'An open afternoon and a little curiosity']] },
  { ask: 'After a busy week, what brings you back to life?', choices: [['I', 'A quiet evening in my own space'], ['E', 'Good company and a lively conversation']] },
  { ask: 'What draws you into someone’s story?', choices: [['N', 'The bigger idea behind it'], ['S', 'The details that make me feel like I was there']] },
  { ask: 'You and your date disagree. Your first instinct is to…', choices: [['T', 'Work out where our reasoning differs'], ['F', 'Understand what matters to them about it']] },
  { ask: 'Dinner plans fall through. What feels more like you?', choices: [['P', 'Wander until something catches our eye'], ['J', 'Pick a new spot and make a reservation']] },
  { ask: 'When an idea is taking shape, you like to…', choices: [['E', 'Talk it through with someone'], ['I', 'Sit with it before I share']] },
  { ask: 'You leave a great first date remembering…', choices: [['S', 'The little things they said and did'], ['N', 'The places our conversation could go next']] }
];

const TYPE_STORIES = {
  ENFJ: ['The encourager', 'You notice what lights someone up and give them room to shine.'],
  ENFP: ['The spark', 'A good question can take you anywhere. You love discovering the unexpected in someone.'],
  ENTJ: ['The instigator', 'You turn good ideas into plans and appreciate someone who challenges you.'],
  ENTP: ['The explorer', 'You follow your curiosity and enjoy a conversation that takes an unexpected turn.'],
  ESFJ: ['The host', 'You make people feel welcome and remember the small things that matter.'],
  ESFP: ['The improviser', 'You find fun in ordinary moments and love having someone along for the ride.'],
  ESTJ: ['The organizer', 'You show that you care by following through and making time for people.'],
  ESTP: ['The adventurer', 'You like finding out as you go. Shared experiences bring you close to someone.'],
  INFJ: ['The listener', 'You look for meaning in the little things and enjoy getting past small talk.'],
  INFP: ['The dreamer', 'You open up through shared values, imagination, and honest conversations.'],
  INTJ: ['The visionary', 'You think a few steps ahead and light up when someone gets curious with you.'],
  INTP: ['The thinker', 'You enjoy following an intriguing question wherever it takes you.'],
  ISFJ: ['The steady heart', 'You build trust through thoughtful gestures and the details you remember.'],
  ISFP: ['The observer', 'You notice beauty in everyday life and connect through the things you do together.'],
  ISTJ: ['The anchor', 'You appreciate clarity and show people they can count on you.'],
  ISTP: ['The maker', 'You enjoy exploring at your own pace and connecting over a shared activity.']
};

export function scoreAnswers(answers) {
  return ['EI', 'SN', 'TF', 'JP'].map(pair => {
    const relevant = answers.filter(answer => pair.includes(answer));
    const balance = relevant.reduce((sum, answer) => sum + (answer === pair[0] ? 1 : -1), 0);
    return balance === 0 ? relevant[0] : pair[balance > 0 ? 0 : 1];
  }).join('');
}

// A playful preference heuristic for ordering introductions in the demo.
export function compatibility(typeA, typeB) {
  if (!Object.hasOwn(TYPE_STORIES, typeA) || !Object.hasOwn(TYPE_STORIES, typeB)) return 0;
  return 58 + (typeA[0] !== typeB[0] ? 11 : 6) + (typeA[1] === typeB[1] ? 14 : 3)
    + (typeA[2] !== typeB[2] ? 7 : 5) + (typeA[3] !== typeB[3] ? 7 : 4);
}

export async function resizePhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file for your photo.');
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose a photo smaller than 12 MB.');
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(400, side);
    const context = canvas.getContext('2d');
    context.fillStyle = '#f6edf4';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height);
    // Keep three uploaded pictures small enough to save together on mobile.
    let quality = 0.74;
    let encoded = canvas.toDataURL('image/jpeg', quality);
    while (encoded.length > 40000 && quality > 0.26) {
      quality -= 0.12;
      encoded = canvas.toDataURL('image/jpeg', quality);
    }
    return encoded;
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function mountQuiz(container, {onComplete, onCancel, onType, finishLabel = 'Meet people', initialProfile = {}} = {}) {
  initialProfile = initialProfile || {};
  const draft = {
    name: initialProfile.name || '', age: initialProfile.age || '',
    location: initialProfile.location || '', bio: initialProfile.bio || '', photo: initialProfile.photo || '',
    interests: Array.isArray(initialProfile.interests) ? initialProfile.interests.join(', ') : '',
    prompt: initialProfile.prompt || 'A perfect Sunday starts with…', answer: initialProfile.answer || ''
  };
  const answers = [];
  let step = 0;
  let busy = false;
  const root = document.createElement('section');
  root.className = 'bc-quiz';
  root.setAttribute('aria-label', 'Personality quiz and profile');
  container.replaceChildren(root);

  function frame(label, back) {
    root.innerHTML = '<div class="bcq-top"><button class="bcq-back" type="button" aria-label="Go back">←</button><span></span></div><div class="bcq-content"></div>';
    root.querySelector('.bcq-top span').textContent = label;
    root.querySelector('.bcq-back').onclick = back;
    return root.querySelector('.bcq-content');
  }

  function focusHeading() {
    const heading = root.querySelector('h1');
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
  }

  function question(focus = true) {
    const content = frame('Personality quiz', () => {
      if (step === 0) return onCancel?.();
      step -= 1;
      question();
    });
    const current = QUESTIONS[step];
    content.innerHTML = '<div class="bcq-progress" aria-hidden="true"></div><span class="bcq-counter"></span><h1></h1><div class="bcq-options"></div>';
    const progress = content.querySelector('.bcq-progress');
    for (let i = 0; i < QUESTIONS.length; i++) {
      const segment = document.createElement('span');
      if (i <= step) segment.className = 'bcq-filled';
      progress.append(segment);
    }
    content.querySelector('.bcq-counter').textContent = 'Question ' + (step + 1) + ' of ' + QUESTIONS.length;
    content.querySelector('h1').textContent = current.ask;
    const list = content.querySelector('.bcq-options');
    current.choices.forEach(([value, label]) => {
      const button = document.createElement('button');
      button.className = 'bcq-option' + (answers[step] === value ? ' bcq-selected' : '');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => {
        answers[step] = value;
        step += 1;
        if (step === QUESTIONS.length) showResult();
        else question();
      };
      list.append(button);
    });
    if (focus) focusHeading();
  }

  function showResult() {
    const type = scoreAnswers(answers);
    const [name, story] = TYPE_STORIES[type];
    const content = frame('Your personality', () => { step = QUESTIONS.length - 1; question(); });
    content.innerHTML = '<div class="bcq-result"><span class="bcq-type"></span><h1></h1><p></p></div><p class="bcq-note">Your answers help us suggest someone to meet. Think of your type as a conversation starter.</p><button class="bcq-primary" type="button">Create my profile <span aria-hidden="true">→</span></button>';
    content.querySelector('.bcq-type').textContent = type;
    content.querySelector('h1').textContent = name;
    content.querySelector('.bcq-result p').textContent = story;
    const next = content.querySelector('button');
    if (onType) {
      next.textContent = finishLabel;
      const error = document.createElement('p');
      error.className = 'bcq-error';
      error.setAttribute('role', 'alert');
      next.after(error);
      next.onclick = async () => {
        if (next.disabled) return;
        next.disabled = true;
        error.textContent = '';
        try { await onType(type); }
        catch (err) { error.textContent = err?.message || 'Couldn’t save your result. Try again.'; }
        finally { next.disabled = false; }
      };
    } else {
      next.onclick = () => profileForm(type);
    }
    focusHeading();
  }

  function profileForm(type) {
    const content = frame('Your profile', () => { if (!busy) showResult(); });
    content.innerHTML = `
      <h1>A little about you.</h1>
      <p class="bcq-sub">Introduce yourself to your next chance encounter.</p>
      <form class="bcq-form">
        <label class="bcq-photo"><span class="bcq-avatar" aria-hidden="true">+</span><span class="bcq-photo-text">Add a photo <small>Optional</small></span>
          <input type="file" name="picture" accept="image/*" aria-label="Choose a profile photo"></label>
        <div class="bcq-pair"><label>First name<input name="name" autocomplete="given-name" required maxlength="35" placeholder="Your name"></label>
        <label>Age<input type="number" inputmode="numeric" name="age" required min="18" max="120" step="1" placeholder="18+"></label></div>
        <label>Location<input required name="location" autocomplete="address-level2" maxlength="60" placeholder="City or neighborhood"></label>
        <label>About you<textarea required name="bio" maxlength="160" rows="2" placeholder="Something you’d love to talk about…"></textarea></label>
        <label>Interests<input required name="interests" maxlength="170" placeholder="Ceramics, hiking, live music" aria-describedby="bcq-interests-help"><small id="bcq-interests-help" class="bcq-field-help">Separate up to five interests with commas.</small></label>
        <label>Conversation prompt<select name="prompt">
          <option>A perfect Sunday starts with…</option><option>Ask me about…</option><option>My most spontaneous decision was…</option><option>I could talk for hours about…</option>
        </select></label>
        <label>Your answer<textarea required name="answer" maxlength="160" rows="2" placeholder="Give someone a place to start."></textarea></label>
        <p class="bcq-error" role="alert"></p>
        <button class="bcq-primary" type="submit">Finish profile <span aria-hidden="true">→</span></button>
      </form>`;
    const form = content.querySelector('form');
    const avatar = form.querySelector('.bcq-avatar');
    const submit = form.querySelector('[type="submit"]');
    const error = form.querySelector('.bcq-error');
    function showPhoto() {
      if (draft.photo) {
        const img = new Image();
        img.alt = '';
        img.src = draft.photo;
        avatar.replaceChildren(img);
        form.querySelector('.bcq-photo-text').textContent = 'Change photo';
      }
    }
    showPhoto();
    const promptSelect = form.elements.prompt;
    if (!Array.from(promptSelect.options).some(option => option.value === draft.prompt)) {
      promptSelect.add(new Option(draft.prompt, draft.prompt));
    }
    for (const key of ['name', 'age', 'location', 'bio', 'interests', 'prompt', 'answer']) {
      const input = form.elements.namedItem(key);
      input.value = draft[key];
      input.addEventListener('input', () => {
        draft[key] = input.value;
        input.setCustomValidity('');
      });
    }
    const picture = form.elements.picture;
    picture.onchange = async () => {
      const file = picture.files[0];
      if (!file) return;
      busy = picture.disabled = submit.disabled = true;
      error.textContent = '';
      try {
        draft.photo = await resizePhoto(file);
        showPhoto();
      } catch (err) {
        error.textContent = err instanceof DOMException ? 'That photo could not be opened. Choose a JPG or PNG.' : err.message;
      } finally {
        busy = picture.disabled = submit.disabled = false;
      }
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      for (const key of ['name', 'location', 'bio', 'answer']) {
        if (!draft[key].trim()) {
          form.elements.namedItem(key).setCustomValidity('Please fill in this field.');
          form.reportValidity();
          return;
        }
      }
      const interests = [...new Set(draft.interests.split(',').map(text => text.trim()).filter(Boolean))];
      if (!interests.length || interests.length > 5 || interests.some(interest => interest.length > 32)) {
        form.elements.interests.setCustomValidity('Add one to five interests, up to 32 characters each.');
        form.reportValidity();
        return;
      }
      busy = submit.disabled = true;
      error.textContent = '';
      try {
        await onComplete?.({name:draft.name.trim(), age:Number(draft.age), location:draft.location.trim(),
          bio:draft.bio.trim(), interests, prompt:draft.prompt, answer:draft.answer.trim(), type, photo:draft.photo});
      } catch (err) {
        error.textContent = err?.message || 'Couldn’t save your profile. Try again.';
      } finally {
        busy = submit.disabled = false;
      }
    };
    focusHeading();
  }

  question(false);
  return () => root.remove();
}
