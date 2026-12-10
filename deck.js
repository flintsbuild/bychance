import {compatibility} from './quiz.js';

const samples = [
  {
    name: 'Amara', age: 28, location: 'Brooklyn, NY', type: 'INFJ', photo: '/images/portrait-3.jpg',
    bio: 'I work in publishing and my apartment has more books than chairs. Always up for a walk that ends in dumplings.',
    interests: ['Used bookstores', 'Pottery', 'Long walks'], prompt: 'A perfect Sunday starts with…',
    answer: 'Coffee, a stack of unread magazines, and a text from someone who knows where to find great pastries.'
  },
  {
    name: 'Luca', age: 30, location: 'Queens, NY', type: 'ENFP', photo: '/images/portrait-4.jpg',
    bio: 'I cook for friends on Sundays and will absolutely ask for your opinion on the sauce. My playlists have no respectable theme.',
    interests: ['Cooking', 'Live jazz', 'Film cameras'], prompt: 'Ask me about…',
    answer: 'The time I traded my last concert ticket for a pasta lesson.'
  },
  {
    name: 'Noor', age: 27, location: 'Jersey City, NJ', type: 'INTJ', photo: '/images/portrait-5.jpg',
    bio: 'Civil engineer, balcony gardener, and the friend who finds the best picnic spot. I make a mean cardamom latte.',
    interests: ['Architecture', 'Gardening', 'Bouldering'], prompt: 'I could talk for hours about…',
    answer: 'What our cities would look like if we designed them around a really good walk.'
  },
  {
    name: 'Ellis', age: 29, location: 'New York, NY', type: 'ENTP', photo: '/images/portrait-6.jpg',
    bio: 'Museum educator with a soft spot for terrible puns. I usually have a sketchbook and at least one spare pencil.',
    interests: ['Drawing', 'Comedy', 'Night markets'], prompt: 'My most spontaneous decision was…',
    answer: 'Taking the last seat in a community improv class. I’m still there every Thursday.'
  }
];

function node(tag, className, value) {
  const element = document.createElement(tag);
  element.className = className;
  if (value != null) element.textContent = value;
  return element;
}

function readProgress(key) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isInteger(value) ? Math.max(0, Math.min(samples.length, value)) : 0;
  } catch { return 0; }
}

function displayPhoto(photo) {
  if (typeof photo !== 'string') return '';
  if (/^\/images\/[A-Za-z0-9._-]+$/.test(photo) || /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)) return photo;
  return '';
}

export function mountDeck(container, {me = {}, peer, seat = '', pair = '', onPeerSwipe, onWaiting}) {
  const key = 'bc:sample-cards:v1:' + JSON.stringify([pair, seat || me.id || me.name]);
  let cursor = readProgress(key);
  const candidates = [...samples].sort((a, b) => compatibility(me.type, b.type) - compatibility(me.type, a.type));
  let disposed = false;
  let busy = false;
  let showing = 0;
  const root = node('section', 'bc-deck');
  const status = node('p', 'bcd-status');
  status.setAttribute('role', 'status');
  container.replaceChildren(root);

  function render(announce = false) {
    if (disposed) return;
    const sample = cursor < candidates.length;
    const person = sample ? candidates[cursor] : peer;
    if (!person) {
      root.replaceChildren(node('p','bcd-wait','Waiting for your introduction…'));
      queueMicrotask(() => { if (!disposed) onWaiting?.(); });
      return;
    }
    const serial = ++showing;
    const card = node('article', 'bcd-card');
    const imageBox = node('div', 'bcd-image');
    const fallback = node('span', 'bcd-initial', (person.name || '?').trim().charAt(0));
    imageBox.append(fallback);
    const source = displayPhoto(person.photo);
    if (source) {
      const img = node('img', 'bcd-photo');
      img.alt = '';
      img.src = source;
      img.onerror = () => img.remove();
      img.draggable = false;
      imageBox.append(img);
    }
    const badge = node('span','bcd-tag',sample ? 'Sample profile' : 'Your introduction');
    imageBox.append(badge);

    const info = node('div', 'bcd-info');
    const name = node('h2', 'bcd-name', [person.name, person.age].filter(Boolean).join(', '));
    name.tabIndex = -1;
    const details = [person.location, person.type].filter(Boolean);
    info.append(name);
    if (details.length) info.append(node('p','bcd-meta',details.join('  ·  ')));
    if (person.bio) info.append(node('p', 'bcd-bio', person.bio));
    if (Array.isArray(person.interests) && person.interests.length) {
      const tags = node('ul','bcd-interests');
      tags.setAttribute('aria-label','Interests');
      for (const interest of person.interests) tags.append(node('li','',interest));
      info.append(tags);
    }
    if (person.prompt && person.answer) {
      const prompt = node('div','bcd-prompt');
      prompt.append(node('h3', '', person.prompt), node('p', '', person.answer));
      info.append(prompt);
    }
    card.append(imageBox, info);

    const controls = node('div','bcd-controls');
    const pass = node('button','bcd-pass','×  Pass');
    const like = node('button','bcd-like','♡  Like');
    for (const btn of [pass,like]) btn.type = 'button';
    controls.append(pass, like);
    async function choose(liked) {
      if (busy || disposed || showing !== serial) return;
      busy = pass.disabled = like.disabled = true;
      if (sample) {
        cursor += 1;
        try { localStorage.setItem(key, String(cursor)); } catch {}
        busy = false;
        render(true);
      } else {
        try {
          await onPeerSwipe?.(liked);
        } catch (err) {
          if (!disposed) status.textContent = err?.message || 'Your choice could not be saved. Try again.';
        } finally {
          if (!disposed) busy = pass.disabled = like.disabled = false;
        }
      }
    }
    pass.onclick = () => choose(false);
    like.onclick = () => choose(true);
    let start;
    card.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      start = {x:event.clientX, y:event.clientY};
      card.setPointerCapture(event.pointerId);
    };
    card.onpointercancel = () => { start = null; };
    card.onpointerup = event => {
      if (!start) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      start = null;
      if (Math.abs(x) >= 60 && Math.abs(x) > Math.abs(y) * 1.6) choose(x > 0);
    };

    root.replaceChildren(card, controls, status);
    status.textContent = sample ? 'Practice swiping. Choices on sample profiles stay on this device.' : 'Your choice is private unless you both like each other.';
    if (announce) name.focus({preventScroll:true});
  }
  render();
  return () => { disposed = true; root.remove(); };
}
