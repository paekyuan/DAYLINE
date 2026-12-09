import {workPages} from './platform-services.js?v=1';

const {pathname,search,hash} = location;
const page = hash.slice(1);
const fragment = [...workPages,'events','tasks'].includes(page) ? hash : '';
const path = pathname === '/work' ? '/work' : '/';
const link = document.querySelector('a[href^="/signin-with-chatgpt"]');
link.href = '/signin-with-chatgpt?return_to='+encodeURIComponent(path+search+fragment);
