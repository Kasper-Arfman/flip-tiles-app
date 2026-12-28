# Store assets

What goes to the app stores and into the native apps. None of it is part of the game itself: the
website and the app are built from `src/` and `public/`. Most pictures here are made by scripts
from the game's own icon and screens; make them again rather than editing them by hand.

| Folder | What | Made by | Goes to |
| --- | --- | --- | --- |
| `icons/` | the app icon (whole, and its two layers for Android's adaptive icon) and the splash screens | `npm run icons` (`scripts/make-icons.mjs`, from `public/icon.svg`) | `@capacitor/assets` turns them into every size in `android/` and `ios/` (the same command) |
| `android/` | Google Play's 512x512 icon, feature graphic (1024x500), phone and tablet screenshots | `store-icon-512.png`: `npm run icons`; the rest: `node scripts/make-store-images.mjs` | the Play Console, *Store listing* |
| `ios/` | iPhone and iPad screenshots, the product page header and search picture | `node scripts/make-store-images.mjs` | App Store Connect |
| `coin-packs/` | a picture per coin pack | `node scripts/make-pack-images.mjs` | App Store Connect, the in-app purchases' promotional images |
| `listing/` | the store texts (title, descriptions, App Store answers), written by hand | (`node scripts/check-listing.mjs` checks their lengths) | pasted into both stores |

More in [releasing to the stores](../docs/developer/deploy/stores.md).
