export const characters = Object.freeze({
  rabbit:'토끼',
  bear:'곰',
  cat:'고양이',
  penguin:'펭귄',
  dog:'강아지',
  fox:'여우'
});

export function accountAvatar(character, name, escape) {
  const inside = Object.hasOwn(characters, character)
    ? '<img src="/avatars/'+character+'.webp" width="474" height="474" alt="">'
    : escape(Array.from(name.trim())[0] || 'U');
  return '<span class="account-avatar" aria-hidden="true">'+inside+'</span>';
}
