package com.hearqa.music;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.hearqa.music.player.AudioFocusPlugin;
import com.hearqa.music.player.NativeAudioPlugin;



/**
 * HearQA Music host Activity.
 *
 * Two responsibilities beyond hosting the WebView:
 *   1. Register {@link NativeAudioPlugin} so JS can reach the background
 *      playback service.
 *   2. Bridge the platform SpeechRecognizer for voice search — the WebView's
 *      own Web Speech implementation is unreliable on Android.
 *
 * Deliberately NOT doing immersive sticky fullscreen any more. The previous
 * version forced SYSTEM_UI_FLAG_IMMERSIVE_STICKY on every resume, which fights
 * the notification shade — precisely where a music app's transport controls
 * live.
 */
public class MainActivity extends BridgeActivity {


    /** How many ranked hypotheses to ask the platform recogniser for. */

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must be registered BEFORE super.onCreate() or the bridge starts
        // without it and every JS call rejects as "plugin not implemented".
        registerPlugin(NativeAudioPlugin.class);
        // Audio focus for the WebView path, which is what nearly every track
        // actually plays through. Without it a phone call talks over the music
        // and unplugging headphones blasts the phone speaker — ExoPlayer gets
        // both for free, the iframe gets neither. See AudioFocusPlugin.
        registerPlugin(AudioFocusPlugin.class);
        super.onCreate(savedInstanceState);

        // Set the window background directly; theming it was unreliable and
        // produced a white flash on cold start.
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor("#09090b")));

        // DRAW BEHIND THE SYSTEM BARS — reported three times as "a tab bar
        // with 3 icons below my tab bar".
        //
        // Declaring the bars transparent in the THEME is necessary and not
        // sufficient. Until the window is also told to fit its content behind
        // them, Android lays the content out ABOVE the navigation bar and
        // paints that bar with its own background — which is exactly the strip
        // that appears under the app's own tab bar. `setDecorFitsSystemWindows`
        // is the API that moves the content behind; without it the theme
        // colours apply to a bar the app never reaches.
        //
        // Done in code rather than only in XML because the two halves must not
        // drift, and because verifying it in the compiled resources (which I
        // did) proves the COLOUR is set while saying nothing about the layout.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        // AND PUBLISH THE INSETS TO THE WEB LAYER — the half that was missing,
        // and the reason a 3-button navigation bar kept appearing as a second
        // tab bar under the app's own.
        //
        // `setDecorFitsSystemWindows(false)` only says "draw behind the bars".
        // It does NOT give the page the bar sizes. Measured live on the device
        // (Galaxy S23 FE, Android 16, 3-button nav): the navigation bar owns
        // y=2205..2340, i.e. 135 physical px — while the WebView reported
        // `env(safe-area-inset-bottom)` as **0**. `TabBar` pads itself by that
        // value, so it padded by nothing and the system bar sat on top of it.
        //
        // Chromium only fills `env(safe-area-inset-*)` from a DISPLAY CUTOUT,
        // never from the navigation bar, so `viewport-fit=cover` (which this
        // app already sets) cannot fix it. The values have to be handed over
        // explicitly, as CSS custom properties the stylesheet can read.
        final android.webkit.WebView webView = getBridge().getWebView();
        // The last insets seen, so a page that loads AFTER the system
        // dispatched them still gets the values (see the WebViewClient below).
        final int[] lastInsets = new int[] { 0, 0, 0, 0 };
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(webView, (v, insets) -> {
            // `systemBars()` alone is NOT enough on Samsung One UI: during
            // startup, and again after any window animation, the dispatch
            // reports bottom=0 even in 3-button mode with a 135px bar present
            // (observed live: 48 on one launch, 0 on the next, same device and
            // same settings). Taking the max with the NAVIGATION-BAR-specific
            // inset, and with the largest value seen so far, makes the result
            // stable instead of dependent on which dispatch happens to land
            // last — which is what made this look fixed and then regress.
            androidx.core.graphics.Insets bars =
                androidx.core.graphics.Insets.max(
                    insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars()),
                    insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.navigationBars()));
            float density = getResources().getDisplayMetrics().density;
            // CSS px, not physical px — the page thinks in CSS pixels.
            final int top = Math.max(Math.round(bars.top / density), lastInsets[0]);
            final int bottom = Math.max(Math.round(bars.bottom / density), lastInsets[1]);
            final int left = Math.round(bars.left / density);
            final int right = Math.round(bars.right / density);
            lastInsets[0] = top; lastInsets[1] = bottom; lastInsets[2] = left; lastInsets[3] = right;
            // Pushed on EVERY dispatch, and the last one wins. The first
            // dispatch is (0,0) and races the page load — measured: page
            // finished at .521 with bottom=0, the real bottom=48 arrived at
            // .567, 46 ms later. Re-stamping only on page load therefore
            // captured the zeros. Setting the properties on each dispatch
            // means the late, correct values always land on the live document.
            // Set the properties AND announce the change.
            //
            // Measured on the device, and this is the whole bug: the native
            // side published `bottom=48` at .113, and the tab bar — which
            // measures itself once, on mount — read `0px` at .125 and never
            // looked again. Its ResizeObserver could not help, because with
            // padding still 0 the element never resized. The values were
            // correct and simply arrived after the only read.
            //
            // A custom event lets the page re-measure when the numbers land.
            v.post(() -> webView.evaluateJavascript(
                "(function(){var r=document.documentElement.style;" +
                "r.setProperty('--android-inset-top','" + top + "px');" +
                "r.setProperty('--android-inset-bottom','" + bottom + "px');" +
                "r.setProperty('--android-inset-left','" + left + "px');" +
                "r.setProperty('--android-inset-right','" + right + "px');" +
                "window.dispatchEvent(new CustomEvent('hearqa:insets'));})()",
                null));
            android.util.Log.i("HEARQA", "insets top=" + top + " bottom=" + bottom);
            // Return the insets UNCONSUMED: the app draws edge to edge on
            // purpose, and consuming them would stop any child from seeing them.
            return insets;
        });

        // ASK FOR THEM. Registering the listener is not enough: it only fires
        // when the system next dispatches insets, and by `onCreate` the WebView
        // may not be attached yet — so the first (and often only) dispatch is
        // missed entirely and the callback never runs. That is precisely what
        // happened: no crash, no JS error, and `--android-inset-bottom` simply
        // never got set, leaving the navigation bar overlapping the tab bar.
        //
        // `requestApplyInsets` once attached forces a dispatch.
        webView.addOnAttachStateChangeListener(new android.view.View.OnAttachStateChangeListener() {
            @Override public void onViewAttachedToWindow(android.view.View v) {
                androidx.core.view.ViewCompat.requestApplyInsets(v);
            }
            @Override public void onViewDetachedFromWindow(android.view.View v) {}
        });
        androidx.core.view.ViewCompat.requestApplyInsets(webView);

        // RE-STAMP ON EVERY PAGE LOAD — the step that made this actually work.
        //
        // Measured on the device: the insets arrive ~180 ms AFTER the activity
        // is displayed, while the WebView is still loading. So the custom
        // properties were being set on a document that was then replaced, and
        // the finished page had none of them — the listener fired with the
        // right numbers (top=34 bottom=48) and the tab bar still did not move.
        //
        // Chaining onto Capacitor's own client rather than replacing it: the
        // bridge depends on its callbacks, and overwriting them silently breaks
        // plugin messaging.
        final android.webkit.WebViewClient existing = null; // Capacitor sets its own; we only add.
        webView.setWebViewClient(new com.getcapacitor.BridgeWebViewClient(getBridge()) {
            @Override
            public void onPageFinished(android.webkit.WebView view, String url) {
                super.onPageFinished(view, url);
                view.evaluateJavascript(
                    "document.documentElement.style.setProperty('--android-inset-top','" + lastInsets[0] + "px');" +
                    "document.documentElement.style.setProperty('--android-inset-bottom','" + lastInsets[1] + "px');" +
                    "document.documentElement.style.setProperty('--android-inset-left','" + lastInsets[2] + "px');" +
                    "document.documentElement.style.setProperty('--android-inset-right','" + lastInsets[3] + "px');",
                    null);
                android.util.Log.i("HEARQA", "insets re-stamped on page load bottom=" + lastInsets[1]);
                // Ask the system to dispatch again now that a document exists.
                // Covers the reverse race: a page that finished BEFORE any real
                // inset arrived would otherwise keep the zeros forever.
                androidx.core.view.ViewCompat.requestApplyInsets(view);
            }
        });

        // NEVER SLEEP. This app is used as a counter-top appliance — "is like a
        // tv, tvs don't lock". A tablet that dims after 30 s has to be woken
        // before every interaction, which is the difference between a music
        // player you glance at and a black rectangle.
        //
        // FLAG_KEEP_SCREEN_ON, not a PowerManager WakeLock, for two reasons
        // both sibling apps already document:
        //   * It is WINDOW-scoped, so it lifts automatically when the app is
        //     backgrounded and cannot outlive the Activity. A PARTIAL_WAKE_LOCK
        //     leaks if a crash skips release() — a flat battery by morning.
        //   * It needs no permission.
        // Set here so the behaviour on a cold start is unchanged — the screen
        // never sleeps until the web layer has had a chance to decide.
        //
        // NO LONGER THE LAST WORD. `AudioFocusPlugin.setKeepAwake` clears it
        // when the device is on battery and nothing is playing; see
        // `wakeLockPolicy.ts` for why charging, not "is playing", is the
        // discriminator. Gating on "is playing" alone WOULD fail the case this
        // exists for — the idle screen between songs is exactly the one that
        // times out — which is why the policy keeps the appliance behaviour
        // whenever the device is plugged in or the platform will not say.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override
    public void onResume() {
        super.onResume();
        configureWebView();
    }

    private void configureWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView webView = getBridge().getWebView();
        WebSettings settings = webView.getSettings();

        // Let the app start audio without a synthetic tap — playback is always
        // the result of a real user action in the UI above this layer.
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDomStorageEnabled(true);

        // NOT LOAD_NO_CACHE (what this used to be): that forced a full
        // re-download of the entire web bundle on every single launch.
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        // Grant the mic to the WebView for voice search. Scoped to the
        // requested resources only.
        webView.setWebChromeClient(new WebChromeClient() {
            /**
             * Forward the page's console to logcat.
             *
             * WITHOUT THIS THE WEB LAYER IS SILENT ON A RELEASE BUILD. Chromium
             * does not forward `console.*` unless the host overrides this, so
             * the diagnostics added to the voice and layout paths produced
             * nothing on the device — which is why several failures had to be
             * diagnosed by inference instead of by reading what the app said.
             *
             * Read with:  adb logcat -s HEARQA_JS:I
             */
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage m) {
                android.util.Log.i("HEARQA_JS", m.message());
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                // GRANT THE MICROPHONE ONLY. This used to pass
                // `request.getResources()` straight through, which grants
                // whatever the page asked for — including the camera. The app
                // has no camera feature, so a blanket grant is capability the
                // WebView never needs and an injected page could ask for.
                //
                // NOTE this can only grant what the APP PROCESS already holds.
                // Android's runtime RECORD_AUDIO permission is a separate,
                // dialog-driven grant; without it this call is a silent no-op
                // and `getUserMedia` fails as a generic NotAllowedError.
                runOnUiThread(() -> {
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                            return;
                        }
                    }
                    request.deny();
                });
            }
        });

    }

}
