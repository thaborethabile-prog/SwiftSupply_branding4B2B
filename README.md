# Swift Supply

A mobile friendly first pass for a B2B branded merchandise studio.

## Open it

Open `index.html` in a browser. The app is static and has no build step.

## Current prototype

- Upload PNG, JPG or WebP logo artwork (up to 12 MB).
- Add a second design for a different cup side; overlapping paired placements are disabled while both designs are loaded.
- Preview the supplied GLB mug model; drag to rotate and scroll to zoom.
- Apply artwork to the cup's UV mapped base colour texture so the print follows the curved mesh.
- Keep logo artwork on the cup wall and outside the handle area.
- Choose the white ceramic finish, logo size, and one of six print placements: front, back, left, right, front + back, or left + right. Side prints are centered toward the clear body panel, away from the handle. The finish configuration retains other colour values for future variants.
- Start a bulk quote request with a 20 unit minimum and quantity based estimate.

The quote form is a front end prototype. It does not yet send or save order requests. The 3D view uses Google's `<model-viewer>` Web Component from its CDN, so an internet connection is required on first load. The supplied model is bundled in `assets/cup.glb` and embedded for compatibility with opening the page directly from disk. The print texture is generated in the browser from the model's mesh positions and UV coordinates.
