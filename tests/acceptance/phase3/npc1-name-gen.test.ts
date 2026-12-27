import { describe, it, expect } from 'vitest';
import { generateName, isNameBlocked, type EthnicityId } from '../../../src/engine/names';

describe('NPC§10 Exam 1: Name Generator', () => {
  it('generates 1,000 names per ethnicity with no consecutive duplicates and no historical names', () => {
    const ethnicities: EthnicityId[] = ['han_south', 'han_north', 'semu', 'mongol'];

    for (const eth of ethnicities) {
      let rng = 135100 + eth.length * 97;
      let prev = '';
      for (let i = 0; i < 1000; i++) {
        const gender = i % 2 === 0 ? 'male' : 'female';
        const res = generateName({
          ethnicity: eth,
          gender,
          role: 'player',
          rngState: rng,
          prevFullNameTh: prev,
        });
        rng = res.nextRng;

        expect(res.nameTh.length).toBeGreaterThan(0);
        expect(res.nameTh).not.toBe(prev);
        expect(isNameBlocked(res.nameTh, res.nameZh)).toBe(false);
        // A-39 explicit check: never 脫歡帖木兒
        expect(res.nameZh).not.toBe('脫歡帖木兒');
        expect(res.nameTh).not.toBe('โตฮอน เตมูร์');
        prev = res.nameTh;
      }
    }
  });
});
