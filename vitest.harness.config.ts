import { defineConfig } from 'vitest/config';

/**
 * Перевірки приймання задач харнеса (Лабораторна 3, крок 00).
 * Окремий конфіг навмисно: на main ці перевірки ЧЕРВОНІ — вони описують
 * зміну, якої ще немає. Звичайний `npm test` їх не бачить.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['harness/checks/**/*.check.ts'],
  },
});