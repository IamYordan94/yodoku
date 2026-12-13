// appInfo.ts — facts about this copy of Yodoku that are fixed when it is built.

// The Android app's version name (android/app/build.gradle), put in by
// vite.config.ts. Empty when it could not be read.
declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

export const CONTACT_EMAIL = 'hello@yodoku.app';
