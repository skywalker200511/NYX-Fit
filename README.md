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

## Updating without losing workouts

For the web tracker, open the same Vercel address and refresh after deployment. Browser data belongs to that address. Changing the address or clearing site data will not carry it over.

For Android, download the new APK and install it over the existing NYX app. Do not uninstall the old app first. Version 1.1 uses the same application ID and release signing key as version 1.0, with a higher version code.

## Cardio estimates

Distance is calculated from time and speed, or entered directly. Walking, running, hiking and cycling use km/h. Swimming and rowing use minutes per 100 m and 500 m respectively. Older pace entries remain readable. Calorie estimates use the latest saved body weight and activity effort. Walking and running with a suitable speed and nonnegative incline use a treadmill oxygen-cost equation. Other estimates use activity values from the [2024 Adult Compendium](https://pacompendium.com/). Estimates include resting energy and vary between individuals.
