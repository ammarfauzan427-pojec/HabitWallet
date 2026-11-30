// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    rules: {
      // Enum dari namespace Expo (contoh: Notifications.AndroidImportance) adalah nilai runtime,
      // bukan named export statis — ruleset import/namespace memberi false positive.
      'import/namespace': 'off',
      // Loader data lokal dipanggil dari effect yang berjalan setelah render,
      // sehingga deklarasi helper di bawah effect aman di runtime.
      'react-hooks/immutability': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
]);
