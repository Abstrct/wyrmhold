import { h } from '../core/dom';
import { HALLOW_COLOR, homeOf, REALM_COLOR } from '../lore';

/** Ysolde and the soulstone occupy the last two cells. The crested
 * Harpy has a separate painting to match its red and ivory plumage. */
export function portrait(kind: number | 'ysolde' | 'soulstone', size = 36) {
  const typeId = kind === 'ysolde' ? 23 : kind === 'soulstone' ? 24 : kind;
  const i = (typeId - 1) % 12;
  const realm = homeOf(typeId);
  const known = typeof kind !== 'number' || (Number.isInteger(kind) && kind >= 1 && kind <= 22);
  const image = typeId === 5 ? 'harpy' : typeId <= 12 ? 'beasts' : 'hallows';
  return h('span', { class: 'beast-portrait', 'aria-hidden': 'true', style: {
    width: size + 'px', height: size + 'px',
    borderColor: realm === 'hallow' || realm === 'bound' || typeof kind !== 'number' ? HALLOW_COLOR : REALM_COLOR[realm],
    backgroundImage: known ? `url(${import.meta.env.BASE_URL}img/${image}.webp)` : 'none',
    backgroundPosition: typeId === 5 ? 'center' : `${(i % 4) * 100 / 3}% ${Math.floor(i / 4) * 50}%`,
    backgroundSize: typeId === 5 ? 'cover' : '400% 300%',
  } });
}
