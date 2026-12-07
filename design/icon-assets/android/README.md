# Android icons

`res/` mirrors the module layout — merge it into `app/src/main/res/`.

| file | where it goes |
| --- | --- |
| `mipmap-*/ic_launcher_foreground.png` | adaptive icon foreground (108dp, artwork inside the 72dp safe zone) |
| `mipmap-*/ic_launcher_monochrome.png` | Android 13+ themed icon |
| `mipmap-*/ic_launcher.png` / `_round.png` | legacy launcher icons (API < 26) |
| `mipmap-anydpi-v26/ic_launcher*.xml` | adaptive icon descriptor |
| `drawable/ic_launcher_background.xml` | background (solid colour or linear gradient) |
| `drawable-*/ic_notification.png` | **status-bar notification icon** (24dp, white, transparent) |

## Manifest

```xml
<application
    android:icon="@mipmap/ic_launcher"
    android:roundIcon="@mipmap/ic_launcher_round">
```

## Notification icon

```kotlin
NotificationCompat.Builder(context, CHANNEL_ID)
    .setSmallIcon(R.drawable.ic_notification) // Android tints it; keep it white-on-transparent
    .build()
```

Do **not** use the launcher icon as the small icon: Android renders it as a
silhouette and any colour/background turns into an unreadable blob.
