// Installs Bluebird as the global `Promise`.
// @ts-expect-error: bluebird ships no type declarations
import Bluebird from 'bluebird';
import { globalPromiseInstalled } from './record.js';

(globalThis as any).Promise = Bluebird;
globalPromiseInstalled();
