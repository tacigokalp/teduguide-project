package edu.tedu.guide;

import android.speech.tts.TextToSpeech;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * B-16 spoken steps in the Android app. The WebView has no speechSynthesis,
 * so this reads the step aloud with Android's own text-to-speech.
 */
@CapacitorPlugin(name = "SpeechOutput")
public class SpeechOutputPlugin extends Plugin {

    private TextToSpeech tts;
    private boolean ready = false;

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), status -> ready = status == TextToSpeech.SUCCESS);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        if (tts == null || !ready) {
            call.reject("not-ready");
            return;
        }
        tts.setLanguage(Locale.forLanguageTag(call.getString("lang", "tr-TR")));
        tts.speak(call.getString("text", ""), TextToSpeech.QUEUE_FLUSH, null, "tedu-guide-step");
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) tts.stop();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) tts.shutdown();
    }
}
