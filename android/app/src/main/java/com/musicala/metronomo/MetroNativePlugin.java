package com.musicala.metronomo;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.WindowManager;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.lang.ref.WeakReference;

/**
 * Puente nativo del metrónomo. Lo llama extras.js con
 * Capacitor.nativePromise('MetroNative', método, opciones).
 *
 *  vibrate          vibra dentro de `delay` ms (el scheduler programa por adelantado)
 *  cancelVibration  descarta las vibraciones pendientes
 *  startBackground  servicio en primer plano + notificación con botón Detener
 *  stopBackground   lo apaga
 *  keepAwake        mantiene la pantalla encendida
 *  share            abre la hoja de compartir de Android con un texto
 */
@CapacitorPlugin(name = "MetroNative")
public class MetroNativePlugin extends Plugin {

    private static WeakReference<MetroNativePlugin> instance = new WeakReference<>(null);

    private Vibrator vibrator;
    private HandlerThread thread;
    private Handler handler;

    @Override
    public void load() {
        instance = new WeakReference<>(this);
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            vibrator = vm != null ? vm.getDefaultVibrator() : null;
        } else {
            vibrator = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        }
        // Hilo propio: así la vibración no espera a la interfaz ni al WebView.
        thread = new HandlerThread("metro-vib");
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    /** El botón "Detener" de la notificación avisa a la página. */
    static void notifyStop() {
        MetroNativePlugin p = instance.get();
        if (p != null && p.getBridge() != null) p.getBridge().triggerWindowJSEvent("metroNativeStop");
    }

    @PluginMethod
    public void vibrate(PluginCall call) {
        final int delay = Math.max(0, call.getInt("delay", 0));
        final int duration = Math.max(5, Math.min(500, call.getInt("duration", 30)));
        final int amplitude = Math.max(1, Math.min(255, call.getInt("amplitude", 255)));
        final boolean twice = Boolean.TRUE.equals(call.getBoolean("double", false));
        handler.postDelayed(() -> doVibrate(duration, amplitude, twice), delay);
        call.resolve();
    }

    private void doVibrate(int duration, int amplitude, boolean twice) {
        if (vibrator == null || !vibrator.hasVibrator()) return;
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                int amp = vibrator.hasAmplitudeControl() ? amplitude : VibrationEffect.DEFAULT_AMPLITUDE;
                VibrationEffect effect = twice
                    ? VibrationEffect.createWaveform(new long[] { 0, duration, 50, duration }, new int[] { 0, amp, 0, amp }, -1)
                    : VibrationEffect.createOneShot(duration, amp);
                // Uso "alarma": sigue vibrando con la pantalla apagada y en modo silencio.
                if (Build.VERSION.SDK_INT >= 33) {
                    vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM));
                } else {
                    vibrator.vibrate(
                        effect,
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    );
                }
            } else {
                vibrator.vibrate(twice ? duration * 2L + 50 : duration);
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void cancelVibration(PluginCall call) {
        handler.removeCallbacksAndMessages(null);
        try {
            if (vibrator != null) vibrator.cancel();
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void startBackground(PluginCall call) {
        Context ctx = getContext();
        // Android 13+: sin este permiso el servicio funciona, pero no se ve la notificación.
        if (
            Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            getActivity() != null
        ) {
            ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.POST_NOTIFICATIONS }, 7001);
        }
        Intent i = new Intent(ctx, MetroService.class);
        i.putExtra("text", call.getString("text", ""));
        try {
            ContextCompat.startForegroundService(ctx, i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo iniciar el servicio", e);
        }
    }

    @PluginMethod
    public void stopBackground(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), MetroService.class));
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void keepAwake(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void share(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
            String title = call.getString("title", "");
            if (!title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
            getActivity().startActivity(Intent.createChooser(send, title.isEmpty() ? null : title));
            ret.put("ok", true);
        } catch (Exception e) {
            ret.put("ok", false);
        }
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        try {
            getContext().stopService(new Intent(getContext(), MetroService.class));
        } catch (Exception ignored) {}
        if (handler != null) handler.removeCallbacksAndMessages(null);
        if (thread != null) thread.quitSafely();
    }
}
