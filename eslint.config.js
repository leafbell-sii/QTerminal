import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'target/**',
      'src-tauri/target/**',
      'src-tauri/gen/**',
      'node_modules/**',
      'src/contracts/generated/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      boundaries,
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          project: './tsconfig.json',
        },
      },
      'boundaries/include': ['src/**/*.{ts,tsx}'],
      'boundaries/elements': [
        { type: 'contracts-generated', pattern: 'src/contracts/generated/*', mode: 'file' },
        { type: 'contracts', pattern: 'src/contracts/*', mode: 'file' },
        { type: 'adapters', pattern: 'src/adapters/**', mode: 'file' },
        { type: 'domain', pattern: 'src/domain/**', mode: 'file' },
        { type: 'stores', pattern: 'src/stores/**', mode: 'file' },
        { type: 'app', pattern: 'src/app/**', mode: 'file' },
        { type: 'entry', pattern: 'src/main.tsx', mode: 'file' },
        {
          type: 'feature-public',
          pattern: 'src/features/*/index.{ts,tsx}',
          capture: ['feature'],
          mode: 'file',
        },
        {
          type: 'feature-internal',
          pattern: 'src/features/*/**',
          capture: ['feature'],
          mode: 'file',
        },
        { type: 'shared-utils', pattern: 'src/shared/utils/**', mode: 'file' },
        { type: 'shared', pattern: 'src/shared/**', mode: 'file' },
      ],
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@tauri-apps/*'],
              message:
                'Direct @tauri-apps/* imports are strictly isolated to src/adapters/tauri/**.',
            },
            {
              group: ['@/features/*/*', '../features/*/*', '../../features/*/*'],
              message:
                'Do not import internal files of a feature directly. Use its public index.ts barrel, stores/, or CommandBus.',
            },
          ],
        },
      ],
      'boundaries/element-types': [
        'error',
        {
          default: 'disallow',
          rules: [
            {
              from: 'contracts',
              allow: ['contracts', 'contracts-generated'],
            },
            {
              from: 'adapters',
              allow: ['adapters', 'contracts', 'contracts-generated', 'domain', 'shared', 'shared-utils'],
            },
            {
              from: 'domain',
              allow: ['domain', 'contracts', 'contracts-generated', 'shared-utils'],
            },
            {
              from: 'stores',
              allow: ['stores', 'domain', 'contracts', 'contracts-generated', 'shared', 'shared-utils'],
            },
            {
              from: ['feature-public', 'feature-internal'],
              allow: [
                ['feature-public', { feature: '${from.feature}' }],
                ['feature-internal', { feature: '${from.feature}' }],
                'domain',
                'stores',
                'contracts',
                'contracts-generated',
                'shared',
                'shared-utils',
              ],
            },
            {
              from: ['app', 'entry'],
              allow: [
                'app',
                'feature-public',
                'stores',
                'domain',
                'contracts',
                'contracts-generated',
                'adapters',
                'shared',
                'shared-utils',
              ],
            },
            {
              from: 'shared-utils',
              allow: ['shared-utils'],
            },
            {
              from: 'shared',
              allow: ['shared', 'shared-utils', 'contracts', 'contracts-generated'],
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/adapters/tauri/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.es2022,
    },
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'src/domain/** must stay pure TypeScript without DOM globals.' },
        { name: 'document', message: 'src/domain/** must stay pure TypeScript without DOM globals.' },
        { name: 'navigator', message: 'src/domain/** must stay pure TypeScript without DOM globals.' },
        { name: 'localStorage', message: 'src/domain/** must stay pure TypeScript without DOM globals.' },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'src/domain/** must not import React.' },
            { name: 'react-dom', message: 'src/domain/** must not import react-dom.' },
            { name: 'zustand', message: 'src/domain/** must not import Zustand.' },
          ],
          patterns: [
            {
              group: ['@tauri-apps/*', 'react/*', 'zustand/*'],
              message: 'src/domain/** must remain pure TypeScript with zero UI/store/Tauri imports.',
            },
            {
              group: [
                '@/stores/*',
                '@/features/*',
                '@/adapters/*',
                '@/app/*',
                '**/stores/**',
                '**/features/**',
                '**/adapters/**',
                '**/app/**',
              ],
              message: 'src/domain/** must not depend on stores, features, adapters, or app layers.',
            },
          ],
        },
      ],
    },
  },
);
