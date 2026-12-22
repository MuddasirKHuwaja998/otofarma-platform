import { describe, expect, it } from 'vitest';
import { greetName, nameInitials, tidyName } from './names.js';

describe('names', () => {
  it('turns usernames, emails and capitals into names', () => {
    expect(tidyName('muddsir_khuwaja')).toBe('Muddsir Khuwaja');
    expect(greetName('muddsir_khuwaja')).toBe('Muddsir');
    expect(greetName('Muddasir_Khuwaja')).toBe('Muddasir');
    expect(tidyName('mario.rossi87@gmail.com')).toBe('Mario Rossi');
    expect(greetName('mario.rossi87@gmail.com')).toBe('Mario');
    expect(tidyName('ANNA FERRARO')).toBe('Anna Ferraro');
    expect(tidyName('  anna   ferraro ')).toBe('Anna Ferraro');
    expect(tidyName('GIUSEPPE DE LUCA')).toBe('Giuseppe De Luca');
    expect(tidyName('jan van der berg')).toBe('Jan van der Berg');
    expect(tidyName("maria d'angelo")).toBe("Maria D'Angelo");
    expect(tidyName('anna-maria rossi')).toBe('Anna-Maria Rossi');
    expect(tidyName('muddsir Khuwaja')).toBe('Muddsir Khuwaja');
    expect(tidyName('miko__99')).toBe('Miko');
  });
  it('keeps names written with care', () => {
    expect(tidyName('Maria De Luca')).toBe('Maria De Luca');
    expect(tidyName('Ian McKenzie')).toBe('Ian McKenzie');
    expect(tidyName('Dott.ssa Giovanna Incarnato')).toBe('Dott.ssa Giovanna Incarnato');
    expect(tidyName('Niccolò Ferrà')).toBe('Niccolò Ferrà');
  });
  it('greets by first name, without titles', () => {
    expect(greetName('Dott.ssa Valeria Conte')).toBe('Valeria');
    expect(greetName('dott. mario bianchi')).toBe('Mario');
    expect(greetName('Sig.ra Lucia Ferrara')).toBe('Lucia');
    expect(greetName('')).toBe('');
    expect(greetName(null)).toBe('');
  });
  it('makes avatar initials', () => {
    expect(nameInitials('muddsir_khuwaja')).toBe('MK');
    expect(nameInitials('Dott.ssa Valeria Conte')).toBe('VC');
    expect(nameInitials('Maria Grazia De Luca')).toBe('ML');
    expect(nameInitials('Anna')).toBe('A');
    expect(nameInitials('')).toBe('?');
  });
});
