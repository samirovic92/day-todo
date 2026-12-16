#!/bin/bash
# Builds "Day todo.app" from ../index.html, ../styles.css and ../app.js, installs it
# in /Applications and adds it to Login Items. Needs Xcode Command Line Tools.
# Use --no-install to only build it in mac/build.
set -euo pipefail
cd "$(dirname "$0")"
NAME="Day todo"
ID="${BUNDLE_ID:-local.day-todo}"
APP="build/$NAME.app"
rm -rf build && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web" build/icon.iconset
swiftc -O ${SWIFT_FLAGS:-} -o "$APP/Contents/MacOS/DayTodo" main.swift ${EXTRA_SWIFT:-} -framework Cocoa -framework WebKit -framework UserNotifications
cp ../index.html ../styles.css ../app.js "$APP/Contents/Resources/web/"
cp shim.js "$APP/Contents/Resources/"
for s in 16 32 128 256 512; do
  sips -z $s $s icon.png --out "build/icon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) icon.png --out "build/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns build/icon.iconset -o "$APP/Contents/Resources/AppIcon.icns"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$ID</string>
  <key>CFBundleExecutable</key><string>DayTodo</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --deep --sign - "$APP"
if [ "${1:-}" != "--no-install" ]; then
  # Only this app is quit; the Day todo installed through Claude has another id
  osascript -e "if application id \"$ID\" is running then tell application id \"$ID\" to quit" 2>/dev/null || true
  rm -rf "/Applications/$NAME.app"
  cp -R "$APP" /Applications/
  osascript -e "tell application \"System Events\"
    if not (exists login item \"$NAME\") then make login item at end with properties {path:\"/Applications/$NAME.app\", hidden:false}
  end tell" >/dev/null || echo "Could not add the login item. Add it in System Settings > General > Login Items."
  open "/Applications/$NAME.app"
  echo "Installed in /Applications and added to Login Items."
fi
