# NYX Fitness

NYX is a workout tracker with a rotatable 3D muscle map, set logging, session summaries, training history and local reminders.

## Project layout

- `website/` is the ready-to-host landing site, web tracker and Android APK download.
- `tracker/` contains the React and Vite tracker and landing-page source.
- `android-shell/` contains the Capacitor Android project.

## Vercel

Set the Vercel project Root Directory to the repository root. The root `vercel.json` serves `website/` as the landing page. The tracker is at `/app/` and the APK at `/downloads/NYX-Fitness-Android.apk`.

## Preview locally

From the repository root, run `python -m http.server 8080 --directory website` and open `http://localhost:8080/`.

## Build the tracker and landing page

From `tracker/`, run `npm ci`, `npm test`, `npm run build -- --outDir dist-next`, then `npx vite build --config site/vite.config.js`.

Copy `dist-next/` into `website/app/` and `site-dist/` into `website/`, keeping the Android installer at `website/downloads/NYX-Fitness-Android.apk`.

## Build Android

Install JDK 17 and Android SDK platform 34 with build tools 34.0.0. From `android-shell/`, run `npm ci`, copy the tracker build into `www-current/`, and run `npx cap sync android`. From `android-shell/android/`, run `gradlew.bat assembleRelease` on Windows or `./gradlew assembleRelease` on macOS or Linux.

The release APK is unsigned until signed with the project's private release key. Keep that key and its password private and use the same key for future updates.

Workout data is stored on each device and does not sync between installations.
