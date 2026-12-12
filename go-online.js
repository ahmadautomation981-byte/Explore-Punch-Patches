// Starts the app AND a free ngrok tunnel, then writes the folder you drag onto Netlify.
// ngrok's free account has ONE fixed address, so you deploy to Netlify only once.
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
process.env.PORT = PORT;
require('./server.js'); // the order app: saves to data/ and uploads/ on this PC

const siteDir = path.join(__dirname, 'netlify-site');
const stateFile = path.join(process.env.STORAGE_DIR || __dirname, 'data', 'online-url.txt');
fs.mkdirSync(siteDir, { recursive: true });

const bin = process.env.NGROK || 'ngrok';
const tunnel = spawn(bin, ['http', String(PORT), '--log=stdout']);
tunnel.on('error', (e) => {
  console.log(e.code === 'ENOENT'
    ? '\n  ngrok isn\'t installed (or isn\'t on your PATH).\n  Install it, close this window, and start again. (See README: "Free public link")\n'
    : '\n  Couldn\'t start ngrok: ' + e.message + '\n');
});
let ngrokLog = '';
tunnel.stdout.on('data', (d) => { ngrokLog += d; });
tunnel.on('exit', () => {
  const bad = /ERR_NGROK_\d+|authentication failed/i.exec(ngrokLog);
  console.log(bad
    ? '\n  ngrok stopped: ' + bad[0] + '\n  Most likely you still need to run:  ngrok config add-authtoken YOUR_TOKEN\n'
    : '\n  ngrok stopped. Your public link is offline until you start this again.\n');
});

// ngrok tells us its address on a local port (4040 by default)
const API = process.env.NGROK_API || 'http://127.0.0.1:4040/api/tunnels';
let tries = 0;
const poll = setInterval(() => {
  if (++tries > 40) { clearInterval(poll); return console.log('\n  Couldn\'t get the ngrok address. Check the ngrok messages above.\n'); }
  http.get(API, (res) => {
    let body = ''; res.on('data', (c) => (body += c));
    res.on('end', () => {
      try {
        const t = JSON.parse(body).tunnels.find((x) => x.public_url.startsWith('https://'));
        if (t) { clearInterval(poll); ready(t.public_url); }
      } catch {}
    });
  }).on('error', () => {});
}, 1000);

function ready(url) {
  const toml = `# Forwards every visit to your PC through ngrok.
[[redirects]]
  from = "/*"
  to = "${url}/:splat"
  status = 200
  force = true
  headers = { ngrok-skip-browser-warning = "true" }
`;
  fs.writeFileSync(path.join(siteDir, 'netlify.toml'), toml);
  fs.writeFileSync(path.join(siteDir, 'index.html'), '<!doctype html><title>Explore Punch & Patches</title><p>Explore Punch & Patches is offline right now.</p>');
  let last = ''; try { last = fs.readFileSync(stateFile, 'utf8').trim(); } catch {}
  fs.writeFileSync(stateFile, url);
  console.log('\n  ────────────────────────────────────────────────────────');
  console.log('  Online address: ' + url);
  if (last === url) {
    console.log('\n  Same address as last time. Netlify already points here.');
    console.log('  Nothing to do. Your site is live.');
  } else {
    console.log('\n  FIRST TIME (or the address changed): drag this folder onto Netlify:');
    console.log('       ' + siteDir);
  }
  console.log('\n  Keep this window open. Closing it takes the site offline.');
  console.log('  ────────────────────────────────────────────────────────\n');
}
process.on('SIGINT', () => { tunnel.kill(); process.exit(); });
