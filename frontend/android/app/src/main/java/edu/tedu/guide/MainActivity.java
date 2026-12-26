package edu.tedu.guide;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // app-local plugins must be registered before super.onCreate
        registerPlugin(SpeechInputPlugin.class);
        registerPlugin(SpeechOutputPlugin.class);
        registerPlugin(MotionPlugin.class);
        registerPlugin(WifiScannerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
