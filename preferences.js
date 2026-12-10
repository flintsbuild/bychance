// Older profiles may not include a preference. A restricted viewer always
// requires a matching self-described gender, even for those older profiles.
export function fitsPreference(viewer, person) {
  if (!person) return false;
  switch (viewer?.showMe) {
    case 'men': return person.gender === 'man';
    case 'women': return person.gender === 'woman';
    case undefined:
    case null:
    case '':
    case 'everyone': return true;
    default: return false;
  }
}
