# NYX Fitness website

This package contains the NYX landing page, the installable web tracker under `app/`, and the Android APK under `downloads/`.

## Preview locally

Extract the whole ZIP. From the extracted folder, run `python -m http.server 8080`, then open `http://localhost:8080/`.

## Publish

Upload the contents of the extracted folder to a static HTTPS host. Keep `app/`, `assets/` and `downloads/` in their original locations. A static host such as Cloudflare Pages can accept a direct upload. The website has no server-side database or login.

The Android download is a signed APK. On Android, open the downloaded file and follow the device’s installation prompts. iPhone and desktop users can open the web tracker and add it to their home screen or install it from a supported browser. Web installation and offline caching require HTTPS or localhost.

Workout records stay on the device where they are entered. The Android app and web tracker have separate storage and do not sync.

The website and app are not publicly hosted until you upload this package to a host.
