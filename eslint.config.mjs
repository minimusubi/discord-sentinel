import eslintConfigPrettier from 'eslint-config-prettier';
import globals from 'globals';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default [
	{ ignores: ['.hermes/', 'coverage/', 'data/'] },
	js.configs.recommended,
	...tseslint.configs.recommended,
	{
		languageOptions: { globals: globals.nodeBuiltin },
		rules: {
			curly: 'error',
			'prefer-arrow-callback': 'error',
			'prefer-const': 'error',
			'sort-imports': 'warn',
		},
	},
	eslintConfigPrettier,
];
