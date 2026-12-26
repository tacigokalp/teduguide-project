package edu.tedu.guide;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * C-14: steps and compass heading, used to move the dot between two position fixes.
 *
 * The step detector is the one that was tried in test-app: a peak of the acceleration, then back
 * down, at least 0.3 s apart. Each step is sent to the web app as a "step" event
 * {azimuth: compass degrees, count}. Nothing is stored and no permission is needed.
 */
@CapacitorPlugin(name = "Motion")
public class MotionPlugin extends Plugin implements SensorEventListener {

    private SensorManager sensors;
    private boolean wanted;
    private double gravity = 9.81;
    private double smooth;
    private boolean armed = true;
    private long lastStep;
    private int row;
    private float azimuth = Float.NaN;

    @PluginMethod
    public void start(PluginCall call) {
        wanted = true;
        row = 0;
        azimuth = Float.NaN;
        if (listen()) call.resolve();
        else call.unavailable("This phone has no accelerometer or rotation sensor");
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        unlisten();
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        unlisten(); // no sensors while the app is in the background (battery)
    }

    @Override
    protected void handleOnResume() {
        if (wanted) listen();
    }

    @Override
    protected void handleOnDestroy() {
        unlisten();
    }

    private boolean listen() {
        sensors = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        sensors.unregisterListener(this);
        Sensor acc = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        Sensor rot = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (acc == null || rot == null) return false;
        sensors.registerListener(this, acc, SensorManager.SENSOR_DELAY_GAME);
        sensors.registerListener(this, rot, SensorManager.SENSOR_DELAY_UI);
        return true;
    }

    private void unlisten() {
        if (sensors != null) sensors.unregisterListener(this);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override
    public void onSensorChanged(SensorEvent e) {
        if (e.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR) {
            float[] matrix = new float[9];
            float[] orientation = new float[3];
            SensorManager.getRotationMatrixFromVector(matrix, e.values);
            SensorManager.getOrientation(matrix, orientation);
            azimuth = (float) Math.toDegrees(orientation[0]);
            return;
        }
        double a = Math.sqrt(e.values[0] * e.values[0] + e.values[1] * e.values[1] + e.values[2] * e.values[2]);
        gravity += 0.02 * (a - gravity);
        smooth += 0.25 * (a - gravity - smooth);
        long now = SystemClock.elapsedRealtime();
        if (smooth < 0.2) armed = true;
        if (!armed || smooth <= 0.9 || now - lastStep <= 300) return;
        armed = false;
        row = now - lastStep < 1500 ? row + 1 : 1; // one lone bump is not walking
        lastStep = now;
        if (row < 2 || Float.isNaN(azimuth)) return;
        JSObject step = new JSObject();
        step.put("azimuth", azimuth);
        step.put("count", row == 2 ? 2 : 1); // the first step is counted once walking is certain
        notifyListeners("step", step);
    }
}
