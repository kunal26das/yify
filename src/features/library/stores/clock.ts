const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export const clock = {
  now: (): number => Date.now(),
  random: (): number => Math.random(),
};

export function randomSuffix(length = 10): string {
  let suffix = '';
  for (let index = 0; index < length; index += 1) {
    suffix += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(clock.random() * ALPHABET.length))];
  }
  return suffix;
}

export function newRecordId(prefix: 'd' | 'l', stamp: number): string {
  return `${prefix}_${stamp.toString(36)}_${randomSuffix()}`;
}
