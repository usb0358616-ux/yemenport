import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'android-kotlin/**/*',
      'android-py/**/*',
      'windows-flutter/**/*',
      'desktop-win/**/*',
      'public/**/*',
      '**/*.ts',
      '**/*.tsx',
      '**/*.js',
    ],
  },
  {
    files: ['**/*.rules'],
    ...firebaseRulesPlugin.configs['flat/recommended'],
  },
];
