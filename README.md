# NYX source project

`tracker/` contains the React tracker and the website source in `tracker/site/`. `android-shell/` contains the Android project.

## Build the website and tracker

From `tracker/`, run `npm ci`, `npm test`, `npm run build -- --outDir dist-next`, then `npx vite build --config site/vite.config.js`. The website is in `site-dist/` and the tracker is in `dist-next/`.

## Build Android

Install JDK 17 and Android SDK platform 34 and build tools 34.0.0. From `android-shell/`, run `npm ci`, copy the contents of `../tracker/dist-next/` into a new `www-current/` directory, then run `npx cap sync android`. From `android-shell/android/`, run `gradlew.bat assembleRelease` on Windows or `./gradlew assembleRelease` on macOS or Linux.

The resulting release APK is unsigned. Sign it with the same key used for previous NYX releases. The separately provided private signing kit contains the key and password. Keep it private and backed up.

## Assemble the website

Place the contents of `tracker/dist-next/` in `site-dist/app/` and the signed APK at `site-dist/downloads/NYX-Fitness-Android.apk`. Upload the contents of `site-dist/` to an HTTPS static host.
