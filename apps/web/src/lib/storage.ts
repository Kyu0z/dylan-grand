import { addDays, dayISO, type RoomId } from './data';
export type Stay = {
  checkin: string;
  checkout: string;
  adults: number;
  children: number;
  count: number;
  room: RoomId;
  rate: 'flexible' | 'advance';
  breakfast: boolean;
  transfer: boolean;
  lateCheckout: boolean;
  promo: string;
};
export type Guest = { firstName: string; lastName: string; email: string; phone: string; notes: string; };
const prefix = 'dylan-grand-v3-';
export const defaultStay = (): Stay => {
  const today = dayISO();
  return {
    checkin: today,
    checkout: addDays(today, 1),
    adults: 2,
    children: 0,
    count: 1,
    room: 'deluxe',
    rate: 'flexible',
    breakfast: false,
    transfer: false,
    lateCheckout: false,
    promo: ''
  };
};
export const read = <T,>(key: string, fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  try {
    const v = localStorage.getItem(prefix + key);
    return v ? JSON.parse(v) as T : fallback;
  } catch {
    return fallback;
  }
};
export const write = <T,>(key: string, value: T) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem(prefix + key, JSON.stringify(value));
    window.dispatchEvent(new Event('dylan-storage'));
  }
};
export const getStay = (): Stay => {
  const defaults = defaultStay();
  const stay = { ...defaults, ...read<Partial<Stay>>('stay', {}) };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stay.checkin) || stay.checkin < defaults.checkin ||
    !/^\d{4}-\d{2}-\d{2}$/.test(stay.checkout) || stay.checkout <= stay.checkin) {
    return { ...stay, checkin: defaults.checkin, checkout: defaults.checkout };
  }
  return stay;
};
export const saveStay = (patch: Partial<Stay>) => {
  const next = { ...getStay(), ...patch };
  write('stay', next);
  return next;
};
export const getWishlist = () => read<string[]>('wishlist', []);
export const toggleWishlist = (id: string) => {
  const current = getWishlist();
  const next = current.includes(id) ? current.filter(x => x !== id) : [...current, id];
  write('wishlist', next);
  return next;
};
