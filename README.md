# World Stereo for Android phones

The phone version of World Stereo. It is a separate app from the TV version
(app id `com.worldstereo.phone`), so both can be installed side by side.
The radio, stations, presets and themes are the same as the TV app; the
controls are made for a touchscreen.

## 1. Bundled assets
`app\src\main\assets\hls.min.js` (hls.js 1.5.17, needed for the BBC and other HLS stations) is already included, so there is nothing to download.

## 2. Build the APK in Android Studio
1. Copy the `phone-app` folder to your Android Studio machine.
2. Open Android Studio -> **Open** -> select the `phone-app` folder.
3. Let Gradle sync (accept if Android Studio offers to upgrade Gradle/AGP).
4. Menu: **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
5. Locate the built file at:
   `app\build\outputs\apk\debug\app-debug.apk`

## 3. Install on your phone
1. **Option A — Copy the file:** send `app-debug.apk` to the phone (USB cable, Google Drive, or email it to yourself), tap it in the phone's **Files** app, and allow "install unknown apps" for that app when Android asks. Then tap **Install**.
2. **Option B — USB cable with `adb`:** on the phone open **Settings > About phone** and tap **Build number** 7 times, then turn on **Settings > System > Developer options > USB debugging**. Plug the phone into the PC and run:
   ```bash
   adb devices          # accept the "Allow USB debugging?" prompt on the phone
   adb install -r app\build\outputs\apk\debug\app-debug.apk
   ```
3. Open **World Stereo** from the app drawer. On Android 13 and later, tap **Allow** when it asks about notifications: that shows the "now playing" notification with its **Turn off** button.

## 4. Touch controls
- **Tap:** press a button or preset
- **Hold a preset (~1 sec):** store the current station on it (the phone buzzes)
- **Drag along the tuning dial:** slide the needle; let go to tune the nearest station
- **Tap the tuning dial:** tune the station nearest that spot
- **Swipe the display left / right:** seek to the next / previous station
- **Swipe the preset buttons left / right:** next / previous preset set (A-D)
- **Volume knob:** drag your finger around it
- **Phone volume buttons:** overall media volume
- **Headphone / Bluetooth buttons:** play-pause powers the radio on and off; next / previous seek
- **Back:** close a window or leave edit mode; press twice to switch off and exit
- **Home or lock screen:** the radio keeps playing; tap the notification to come back, or **Turn off** to stop it

The app turns with the phone: upright shows a tall layout, sideways shows the wide one.

## 5. Shared code with the TV app
The page code (`app\src\main\assets`) started as a copy of the TV app v1.2. Files
still named `tv.js` / `tv.css` and the `AndroidTV` bridge name were kept so a fix
in one app can be copied to the other easily. `phone.js` and `phone.css` hold the
touch additions.

## 6. Troubleshooting (`adb logcat`)
If a stream fails while the phone is connected via `adb`:
```bash
adb logcat -s chromium:I AndroidRuntime:E
```
