# metronomomusicala
Metrónomo Musicala

## Versión web
Los archivos de la raíz (`index.html`, `script.js`, `extras.js`, …) son la web/PWA tal cual: se publica sin compilar.

## APK de Android (Capacitor + Android Studio)
Requiere Node, JDK 21 y Android Studio.

```
npm install        # una sola vez
npm run studio     # copia la web a www/, sincroniza y abre android/ en Android Studio
npm run apk        # o compila directo: android/app/build/outputs/apk/debug/MetronomoMusicala-v6.1-debug.apk
```

Después de cambiar cualquier archivo web hay que volver a correr `npm run sync` (o `studio` / `apk`) para que el APK lo reciba.

La parte nativa está en `android/app/src/main/java/com/musicala/metronomo/`:
- `MetroNativePlugin.java`: vibración, pantalla encendida y compartir.
- `MetroService.java`: servicio en primer plano para seguir con la pantalla apagada.
