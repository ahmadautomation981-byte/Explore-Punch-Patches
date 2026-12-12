# Explore Punch & Patches — local order system

Runs entirely on your own computer. No Google account, no internet, no installs beyond Node.js.

## Run it
1. Install Node.js 18 or newer from https://nodejs.org (one time).
2. Double-click `start-windows.bat` (Windows) or `start-mac-linux.command` (Mac/Linux),
   or open a terminal in this folder and run `node server.js`.
3. Open:
   - Order form: http://localhost:3000
   - Owner login: http://localhost:3000/login

The starting password is `123`. Change it in the dashboard under **Settings**.
Forgot it? Delete `data/config.json` and restart the app; the password goes back to `123`.

You're asked for the password again whenever you close the tab or browser, or restart the app.

## Where everything is saved
- `data/orders.json` — every order, status history included
- `uploads/ORD-0001/…` — each order's uploaded design file, in its own folder
- Dashboard → **Export CSV** gives you a spreadsheet of all orders

Back up by copying the `data` and `uploads` folders.

## Other devices on your Wi-Fi
Phones or other PCs on the same network can open `http://YOUR-PC-IP:3000`
(find your IP with `ipconfig` on Windows). Allow Node through the firewall if asked.

## Settings
- Different port: `PORT=4000 node server.js`
- File size limit: 10 MB (change `MAX_BODY` in `server.js` and the check in `public/index.html`)

## Put it online (Render or Railway)
1. Put this folder on GitHub (private repo).
2. Create a new Web Service from that repo. Start command: `node server.js`. No build command.
3. Attach a persistent disk/volume mounted at `/storage`.
4. Add environment variables: `STORAGE_DIR=/storage` and `ADMIN_PASSWORD=<your first password>`.
5. Open the URL the host gives you. Orders: `/`  ·  Owner login: `/login`.
Without the disk, orders and files are deleted every time the app restarts.

## Free public link: Netlify + ngrok (data stays on your PC)
One-time setup:
1. Make a free account at ngrok.com. Install ngrok (Windows: `winget install ngrok.ngrok`).
2. In the ngrok dashboard, copy your authtoken and run once: `ngrok config add-authtoken YOUR_TOKEN`
3. Make a free account at netlify.com.
4. Double-click `start-online-windows.bat`. It prints a folder path (`netlify-site`).
   Drag that folder onto https://app.netlify.com/drop. Done. That Netlify link is your public site.

Every day after that: just double-click `start-online-windows.bat` and leave the window open.
ngrok's free address never changes, so you never deploy to Netlify again.
Optional: press Win+R, type `shell:startup`, and put a shortcut to `start-online-windows.bat` there so it starts with your PC.
Limits: free ngrok has a monthly data cap (about 1 GB) and your PC must be on.
