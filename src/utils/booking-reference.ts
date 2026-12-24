import { randomInt } from 'node:crypto';

// No 0/O, 1/I/L or U: a reference has to survive being read out over the phone.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 8;

/** For example `WB-7K3QXM9P`. Random, so it reveals nothing about how many bookings exist. */
export const newBookingReference = (): string => {
  const code = Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return `WB-${code.join('')}`;
};
