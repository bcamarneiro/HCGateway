<p align="center">
  <img src="app/assets/icon.png" width="96" height="96" alt="The HCGateway icon: a house with a heart">
</p>

<h1 align="center">HCGateway</h1>

<p align="center">
  An Android app that reads your records from Health Connect and sends them to a server you run.
</p>

<p align="center">
  A fork of <a href="https://github.com/ShuchirJ/HCGateway">ShuchirJ/HCGateway</a>. The server is the original's, with one fix. The app reads everything, and its home screen says what happened.
</p>

<p align="center">
  <a href="https://camarneiro.com/HCGateway/">Project page</a>
</p>

![The four tabs of the app's home screen: Data, Syncs, Checks and Settings](docs/img/screens.png)

## What it does

1. **On your phone.** Your watch, your scale and your apps write to Health Connect. The app asks Health Connect for 35 record types and reads the ones you allow.
2. **On the way.** The app sends the records to the server address you typed at login. A sync runs every 2 hours unless you choose another interval, from a foreground service that keeps running when the app is closed.
3. **At home.** The server, a Flask app with a MongoDB database, stores the records. You read them back over a REST API.

The server can also ask the phone to add or delete records in Health Connect. That part needs a Firebase project of your own (see [Firebase](#firebase)).

## What this fork changes

The server (`api/`) is the original's, with one change. The rest is in the app.

- **The server no longer prints your records to its log.** On each sync the original prints the records it receives and the account's document, with its tokens and password hash. The fix is in this fork's `api/` folder, not in the image the original author publishes (see [Run the server](#1-run-the-server)).
- **A sync reads everything.** It reads every page Health Connect has for each record type and sends the records in batches of 250. The original read one page of each type.
- **A sync holds up when something fails.** A request that fails is tried up to three times. One record type failing does not stop the others.
- **One unreadable record no longer hides the rest of its type.** When Health Connect cannot read a record, the app narrows the read around it and skips only that record.
- **Two open pull requests of the original are included.** [#66](https://github.com/ShuchirJ/HCGateway/pull/66) adds the heart rate variability record type, loads the saved sync interval before the service starts, guards the interval field against an empty value, and asks for the health history permission by its real name. [#54](https://github.com/ShuchirJ/HCGateway/pull/54) brings a newer axios.
- **A new look, called Home.** Its own colours, the Rubik typeface, a new icon and splash screen, and a home screen with four tabs (see [The app](#the-app)).
- **The sync range is a setting that sticks.** The stored "Full 30-day sync" choice is read when the app starts. A sync of a date range you pick is in Settings.
- **An alert when syncing stops.** If nothing reaches the server for 24 hours, or for three sync intervals if that is longer, the app sends a notification.
- **Crash reports are off until you switch them on.** In the original they were on, and went to the original author's Sentry, unless you switched them off.
- **Losing the network while a token is renewed no longer logs you out.**
- **A release build can be signed with your own key**, given in environment variables (see [Build the app](#2-build-the-app)).

## The app

The home screen has a card that says whether your data is home and when the last sync was, a "Sync now" button, and four tabs.

| Tab | What it shows |
| --- | --- |
| **Data** | Each record type that has data: how many records the last sync read, which apps wrote them and how recent the latest is. Also the types you did not allow and the types with nothing recorded. |
| **Syncs** | The last 30 syncs: when each ran, whether it was scheduled or started by hand, how long it took, what it read, and what did not go. |
| **Checks** | Seven checks, from end to end: the server answers, you are signed in, Health Connect is available, permissions, scheduled syncs, notifications, and whether your latest record is on the server. |
| **Settings** | The server address, the sync interval in hours, "Full 30-day sync", the alert for when syncing stops, crash reports, a sync of a date range, and "Log out". |

With "Full 30-day sync" on, which is how it starts, each sync reads the last 30 days. With it off, a sync reads from the previous sync on.

## Get started

You run the server and install the app on your phone. The app is an APK: download it from the [latest release](https://github.com/bcamarneiro/HCGateway/releases/latest), or build it yourself.

### 1. Run the server

You need Docker and Docker Compose.

1. Clone this repository.
   ```sh
   git clone https://github.com/bcamarneiro/HCGateway.git
   cd HCGateway
   ```
2. In `docker-compose.yml`, change the MongoDB username and password (`MONGO_INITDB_ROOT_USERNAME` and `MONGO_INITDB_ROOT_PASSWORD`). They come as `root` and `example`.
3. Copy `api/.env.example` to `api/.env` and set `MONGO_URI` in this form:
   ```
   MONGO_URI=mongodb://<username>:<password>@db:27017/hcgateway?authSource=admin
   ```
4. The compose file mounts `api/service-account.json` into the container. Only the `push` and `delete` routes read that file. If you use them, save your Firebase key there (see [Firebase](#firebase)). If you do not, remove that `volumes` entry from the `api` service.
5. Start it.
   ```sh
   docker-compose up -d
   ```

The API listens on port 6644. To use it from your phone, give it an address the phone can reach, for example `https://health.example.net`.

The compose file runs the image the original author publishes (`ghcr.io/shuchirj/hcgateway:latest`). The `api/` folder of this fork has the same code with the one change above, and a `Dockerfile`: to run the fork's server, build the image from it and put its name in the compose file.

### 2. Build the app

Skip this step if you downloaded the APK from the release.

You need Node.js, Java 17 and the Android SDK (with `ANDROID_HOME` set).

1. Install the dependencies from the lockfile, in `app/`.
   ```sh
   cd app
   npx yarn@1.22.22 install --frozen-lockfile
   ```
2. Apply the patch to the foreground service library. Nothing runs it for you.
   ```sh
   npx patch-package
   ```
3. Build the APK.
   ```sh
   export SENTRY_DISABLE_AUTO_UPLOAD=true
   cd android
   ./gradlew assembleRelease
   ```
   The APK is at `app/android/app/build/outputs/apk/release/app-release.apk`.

Without more settings the release build is signed with the debug key in the repository. To sign it with your own key, set these before building:

| Variable | What it is |
| --- | --- |
| `HCGATEWAY_KEYSTORE` | The path to your keystore. |
| `HCGATEWAY_KEYSTORE_PASSWORD_FILE` | A file that holds only the password. |
| `HCGATEWAY_KEY_ALIAS` | The alias of the key. `hcgateway` if you leave it out. |

Android only installs an update over an app signed with the same key, so keep the keystore.

### 3. Install it and log in

1. Install the APK on a phone with Android 8.0 or newer (API level 26) and Health Connect. The APK from the release is signed with this fork's key, and Android does not install it over an app signed with another key: if the original app is on the phone, uninstall it first.
2. Open the app. Type a username, a password and your server's address. The Server field starts with the address of the original project's hosted server: replace it with yours.
3. Press "Log in". If the username is new, the server creates the account.
4. When the app asks, allow the record types you want to send. Press "Sync now" for the first sync, or leave it to the scheduled one.

## Self-hosting

### Server settings

The server reads these from `api/.env`:

| Variable | What it is |
| --- | --- |
| `APP_HOST` | The address to listen on. `0.0.0.0` in the example file. |
| `APP_PORT` | The port. `6644` in the example file. |
| `APP_DEBUG` | Flask's debug mode. `True` in the example file. |
| `MONGO_URI` | The MongoDB connection string. |
| `FCM_PROJECT_ID` | Your Firebase project id. Only `push` and `delete` need it. |
| `SENTRY_DSN` | Optional. Sends the server's errors to a Sentry of yours. |

### Without Docker

You need Python 3 and MongoDB.

1. `cd api`
2. `pip install -r requirements.txt`
3. Copy `.env.example` to `.env` and fill in the values.
4. For `push` and `delete`, save your Firebase key as `service-account.json` in `api/`.
5. `python3 main.py`

### Firebase

Firebase is only needed for `push` and `delete`, the two routes that change Health Connect on the phone. Syncing and reading work without it.

The app is built with the Firebase settings in the repository, which belong to the original project, and they cannot be changed after the build. To push from your own server:

1. Create a Firebase project at https://console.firebase.google.com/ and add an Android app to it.
2. Download its `google-services.json` and put it in `app/firebase/` and in `app/android/app/`, replacing the ones there. Then build the app.
3. In the Firebase console, under Project settings > Service accounts, generate a new private key. Save it as `api/service-account.json`.
4. Set `FCM_PROJECT_ID` in `api/.env`.

### Crash reports

The app can send crash reports to the original author's Sentry. They are off until you switch on "Send crash reports", on the login screen or in Settings. To send them to a Sentry of your own, change the `dsn` in `app/App.js`, the server, organization and project in `app/app.json`, and the same details in `app/android/sentry.properties`.

### The API

Every route is under `/api/v2/`. Every route except `login` and `refresh` needs the header `Authorization: Bearer <token>`.

| Route | What it does |
| --- | --- |
| `POST /api/v2/login` | Takes `username` and `password`. Returns a token that lasts 12 hours, and a refresh token. An unknown username is created. |
| `POST /api/v2/refresh` | Takes `refresh`. Returns a new token. |
| `DELETE /api/v2/revoke` | Revokes the token. |
| `POST /api/v2/sync/<type>` | Stores records. This is what the app calls. |
| `POST /api/v2/fetch/<type>` | Takes `queries`, a MongoDB filter. Returns the records, decrypted. |
| `PUT /api/v2/push/<type>` | Asks the phone to add records to Health Connect. |
| `DELETE /api/v2/delete/<type>` | Asks the phone to delete records from Health Connect. |
| `DELETE /api/v2/sync/<type>` | Deletes records from the server's database. |

The full reference is the original project's: https://hcgateway.shuchir.dev/. The same description is in [`doc/api-documentation.yml`](doc/api-documentation.yml).

### Coming from the Appwrite version

The original project moved its database from Appwrite to MongoDB. If you have data from the Appwrite version, [`scripts/migratedb_1.5.0.py`](scripts/migratedb_1.5.0.py) moves it. The script needs the `appwrite` and `pymongo` libraries.

## Data model

### Accounts

Accounts are in the collection `users` of the database `hcgateway`.

```
users {
    _id: string
    username: string
    password: string
    fcmToken: string
    expiry: datetime
    token: string
    refresh: string
}
```

`password` is an Argon2 hash. The password itself is not stored.

### Records

Each account has its own database, and each record type its own collection in it.

```
hcgateway_[user id] {
    [record type] {
        _id: string
        id: string
        data: string
        app: string
        start: datetime
        end: datetime
    }
}
```

| Field | What it is |
| --- | --- |
| `_id` | The record's id in Health Connect. Sending the same record again updates it. |
| `id` | The same as `_id`. |
| `data` | The rest of the record, as JSON, encrypted with Fernet. `fetch` returns it decrypted. |
| `app` | The package name of the app that wrote the record. |
| `start` | When the record starts, or its time if it has only one. |
| `end` | When the record ends. Empty for a record with only one time. |

The Fernet key is made from the account's password hash, and that hash is in the same MongoDB. So `data` is not readable by itself, but whoever can read the whole database can read it. `_id`, `app`, `start` and `end` are stored as they are.

### Record types

The app asks for these 35 types. The collection has the same name with a lower-case first letter (`HeartRate` is stored in `heartRate`).

`ActiveCaloriesBurned`, `BasalBodyTemperature`, `BasalMetabolicRate`, `BloodGlucose`, `BloodPressure`, `BodyFat`, `BodyTemperature`, `BoneMass`, `CervicalMucus`, `CyclingPedalingCadence`, `Distance`, `ElevationGained`, `ExerciseSession`, `FloorsClimbed`, `HeartRate`, `HeartRateVariabilityRmssd`, `Height`, `Hydration`, `LeanBodyMass`, `MenstruationFlow`, `MenstruationPeriod`, `Nutrition`, `OvulationTest`, `OxygenSaturation`, `Power`, `RespiratoryRate`, `RestingHeartRate`, `SleepSession`, `Speed`, `Steps`, `StepsCadence`, `TotalCaloriesBurned`, `Vo2Max`, `Weight`, `WheelchairPushes`

## Credits and license

HCGateway was created by Shuchir Jain. This is a fork of [ShuchirJ/HCGateway](https://github.com/ShuchirJ/HCGateway), and the server, the API and most of the app are that project's work. If it is useful to you, you can [buy the author a coffee](https://www.buymeacoffee.com/shuchir).

The code is free software under the [GNU General Public License, version 3](LICENSE). The app and the project page use the Rubik typeface, under the [SIL Open Font License](docs/fonts/OFL.txt).

To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).
