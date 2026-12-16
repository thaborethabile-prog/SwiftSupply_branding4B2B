# Swift Supply

A static, mobile-friendly B2B branded merchandise and packaging catalogue with a 3D ceramic mug customizer.

## Open it

Open `index.html` in a browser. There is no build step. The 3D viewer loads from Google's `<model-viewer>` CDN, so an internet connection is needed.

## Current features

- Upload PNG, JPG or WebP logo artwork (up to 12 MB), with an optional second design for another mug side.
- Preview the supplied GLB mug model; drag to rotate and scroll to zoom.
- Apply artwork to the cup's UV-mapped base-colour texture, keeping the print on the cup wall and away from the handle.
- Choose white ceramic, logo size, and front, back, left, right, front + back, or left + right placement. Paired placements turn off while two designs are loaded.
- Browse eight catalogue categories with 58 product records, including the merchandise and packaging items from the expansion brief.
- Open a product-specific information page. Only the everyday ceramic mug is currently marked as 3D customizable; other products are labelled coming soon until their details or models are confirmed.
- Export the current mug design as separate PNG views for its configured print sides. â€œDownload allâ€ packages the separate PNGs into a ZIP file. Export code uses `<model-viewer>`'s render capture API; actual browser export verification is still pending.
- View a 20-unit minimum and an indicative mug estimate.

## Current limits

- The quote form is a front-end preview. It does not send or save quote requests.
- There is no authentication, customer dashboard, administrator dashboard, database or persistent artwork storage yet. Designs and uploaded files stay in page memory until the page is refreshed or closed.
- Products without confirmed specifications, imagery or models are browseable placeholders and cannot be customized or ordered.
- The catalogue is configured in `catalog.js`; there is no admin product editor yet.

## Main files

- `index.html` â€” studio and page shell.
- `app.js` â€” mug customization, 3D mockup export and page routing.
- `catalog.js` â€” product categories and availability records.
- `catalog.css` / `export.css` â€” catalogue and export layouts.
- `assets/cup.glb` â€” supplied source mug model.
- `cup-model.js` â€” embedded model data used by the existing customizer.

