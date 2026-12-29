# NYX Workout Tracker

An installable, offline-capable React and Vite workout tracker. Workouts and
profiles are stored on the current device in browser local storage.

## Run locally

Install Node.js 18 or newer, then run `npm install` and `npm run dev`.
Run `npm test` for the automated tests. Run `npm run build` to create
the deployable `dist` folder, then `npm run preview` to preview the build.

## Share with friends

Deploy the project to an HTTPS static host such as Cloudflare Pages. Connect a
Git repository, use `npm run build` as the build command and `dist` as the
output directory. If the repository contains this project in a subfolder,
select that subfolder as the root directory. Share the resulting HTTPS URL.

On iPhone, open the URL in Safari and use Share → Add to Home Screen. On
Android, use the browser's Install app option. The app includes a manifest,
icons and an offline cache generated during the production build.

## Reminders

Settings lets users choose a time and opt in to local workout reminders.
Notifications require browser permission and a supported HTTPS production
installation. On iPhone, install to the Home Screen first. Reminders are
checked while the app is open and can be delayed by the browser. Reliable
notifications while the app is closed require a push service and a server,
which this version does not include.

## Workout tracking

New sets start blank. Add set creates an empty row and Duplicate set copies
the first row. The summary compares the highest weight with the previous
session of the same workout, or total reps when the highest weight is unchanged.
The figure uses green for one completed set, orange for two and red for three
or more. Stats includes weekly sets, exercise trends and a calendar of saved
workouts. Data does not sync between devices.
