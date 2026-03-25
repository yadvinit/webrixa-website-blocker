# Webrixa — Website Strict Blocker (Chrome)

Chrome extension (Manifest V3) that blocks listed sites using daily time limits **0–12 hours** (with optional extension time) or **strict** password mode. Blocking uses `declarativeNetRequest` redirects to a built-in block page.

**Logo:** Toolbar and options header use `icons/icon.png` for all sizes (Chrome scales it).

## Run it locally

1. Open **Google Chrome**.
2. Go to **`chrome://extensions`**.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked**.
5. Choose this folder: the directory that contains `manifest.json` (this project root).

The extension icon appears in the toolbar. Click it to open settings, or use **Extensions → Webrixa → Details → Extension options**.

### Incognito (on by default in settings)

The manifest uses **`incognito: "spanning"`**, so the **same** block list and limits apply in normal and Incognito windows after Chrome allows it.

Chrome still requires a **one-time** permission:

1. Open **`chrome://extensions`**.
2. Find **Webrixa - Website Strict Blocker** → **Details**.
3. Turn on **Allow in Incognito**.

In the extension’s **Incognito** section you can uncheck **Also block in Incognito** if you only want blocking in normal windows (then leave **Allow in Incognito** off in Chrome). The options page shows whether Incognito access is active.

### After changing code

On **`chrome://extensions`**, click **Reload** on the Webrixa card so Chrome picks up changes to `manifest.json`, the service worker, or other files.

## Quick usage

1. Add a domain (e.g. `youtube.com`) in **Normal** or **Strict** mode.
2. Set a **daily limit** (minutes) for normal mode, or a **strict password** for strict sites.
3. Browse; when the limit is hit you’ll see the block page (extend time for normal mode, or enter password for strict).

**Note:** Blocking only works while the extension is enabled in Chrome. It cannot stop someone from disabling the extension or using another browser.
