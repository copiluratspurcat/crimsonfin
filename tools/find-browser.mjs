import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
export function findBrowser() {
  const cache=join(homedir(),'.cache','puppeteer','chrome');
  let cached=[];
  try { cached=readdirSync(cache).sort().reverse().map(v=>join(cache,v,'chrome-linux64','chrome')); } catch {}
  return [process.env.CRIMSONFIN_BROWSER,
    '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',...cached].find(p=>p&&existsSync(p));
}
