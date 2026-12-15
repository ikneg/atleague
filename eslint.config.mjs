import { FlatCompat } from '@eslint/eslintrc'
export default [{ ignores: ['.next/**', 'next-env.d.ts'] }, ...new FlatCompat({ baseDirectory: import.meta.dirname }).extends('next/core-web-vitals', 'next/typescript')]
