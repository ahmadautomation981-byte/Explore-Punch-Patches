# Explore Punch — local order system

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
