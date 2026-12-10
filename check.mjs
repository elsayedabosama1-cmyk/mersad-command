import { CONSOLE_HTML as H } from '/tmp/merge-work/platform/worker/src/console.js';
console.log('html len', H.length);
console.log('has regsec', H.indexOf('regsec') > 0);
console.log('has lx spread', H.indexOf('o.lx') > 0);
console.log('labelTop refs', (H.match(/labelTop/g) || []).length);
console.log('registry button', H.indexOf('data-k=') > 0);
