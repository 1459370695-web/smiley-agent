import { createRequire } from 'node:module'

// The standalone executable has no neighbouring package.json or project config.
declare const SMILEY_BUILD_VERSION: string
export const standalone = typeof SMILEY_BUILD_VERSION !== 'undefined'
export const version: string = standalone
  ? SMILEY_BUILD_VERSION
  : createRequire(import.meta.url)('../package.json').version
