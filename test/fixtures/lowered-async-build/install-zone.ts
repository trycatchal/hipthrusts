// Installs zone.js's ZoneAwarePromise as the global `Promise`, as an Angular
// SSR server bundle does first.
import 'zone.js/node';
import { globalPromiseInstalled } from './record.js';

globalPromiseInstalled();
