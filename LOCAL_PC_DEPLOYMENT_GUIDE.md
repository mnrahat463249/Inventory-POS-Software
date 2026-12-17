# Dual-Deployment Offline-First Guide (Browser & Local PC)

This Pharmacy POS application is designed to continue billing customers, scanning barcodes, running FEFO/LASA safety checks, and printing VAT receipts **completely offline** when internet service goes down (*Feature Specification Brief, Page 1*).

---

## 1. Local PC Deployment (Pharmacy Computer)

### One-Time Build (When Preparing or Updating the PC)
```powershell
npm install
npm run build
```
This compiles the application and bundles all fonts (`@fontsource/inter`), icons, styles, and scripts into `dist/` with **zero external internet dependencies**.

### Daily Offline Startup (Zero Internet Required)
1. Double-click **`scripts\start-pharmacy-pos.bat`** (or run `npm run start:local` from the project folder).
2. The app launches strictly at **`http://127.0.0.1:4173/pos`**.
3. Keep the terminal window open during business hours.

### Critical Fixed-Port Rule (`127.0.0.1:4173`)
- Browser IndexedDB (`DemoPharmacyManagementDB`) is strictly tied to the exact origin (`http://127.0.0.1:4173`).
- `start:local` enforces `--strictPort`. It will **never** silently fall back to another port (e.g., `4174`).
- If startup says port `4173` is already in use, the POS is already running — simply open `http://127.0.0.1:4173/pos` in Chrome or Edge.

---

## 2. Browser Deployment (Chrome / Edge)

1. Deploy the contents of `dist/` to an HTTPS static host.
2. On the **first online visit**, Chrome/Edge registers `/sw.js` and precaches the static application shell (`index.html`, JS bundles, CSS, local Inter `.woff2` fonts, icons, and manifest).
3. When `"Offline cache ready"` appears, the browser can **reload** and **cold-start** completely offline even if internet service goes down.
4. **Update Safety:** When a new version is deployed, an unobtrusive **"App update ready"** banner appears. The app **never force-reloads** during an active POS checkout — finish the current invoice first, then click **Reload**.

---

## 3. Data Integrity & Origin Isolation

- **No Cloud Dependency:** All invoices, products, FEFO batches, LASA safety logs, and accounting records are stored locally in IndexedDB (`DemoPharmacyManagementDB`).
- **Browser vs Local PC Isolation:** Data stored in a remote HTTPS browser origin is completely separate from Local PC (`http://127.0.0.1:4173`).
- **Daily Backup Recommendation:** Export a JSON backup at the end of each business day via **Settings → Backup & Restore** and store a copy on an external USB drive or secondary folder. *(Never clear Chrome/Edge "Site data" for `http://127.0.0.1:4173` without an up-to-date backup.)*

---

## 4. Service Worker Rollback & Recovery (Without Deleting IndexedDB)

If a cached browser build ever needs to be rolled back without touching pharmacy business data:
1. Open Chrome/Edge DevTools (`F12`) → **Application** → **Service Workers**.
2. Click **Unregister** on `/sw.js`.
3. Under **Application → Storage → Cache Storage**, delete only the `workbox-precache-*` cache entries.
4. **Do NOT click "Clear site data"** and **do NOT delete IndexedDB** (`DemoPharmacyManagementDB` remains 100% intact).
5. Reload the page while online to fetch the latest static files directly.
