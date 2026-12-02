package com.hearqa.music.player

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.view.WindowManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PermissionState
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Audio focus for playback this app does NOT own natively.
 *
 * WHY THIS EXISTS
 * ===============
 * [MusicPlaybackService] gets focus handling for free — ExoPlayer is built with
 * `handleAudioFocus = true`, so it ducks for navigation prompts, pauses for
 * calls, and stops when headphones are unplugged.
 *
 * The YouTube-in-WebView path gets NONE of that, and measured against
 * production it is the path essentially every track takes (10 of 10 real
 * queries returned `adapter: youtube`). So today, on the APK: a phone call
 * talks over the music, and unplugging headphones blasts the track out of the
 * phone speaker in a quiet room.
 *
 * The root cause is that audio focus — an OS-level concern — was implemented
 * as a SIDE EFFECT of choosing ExoPlayer, rather than being owned independently
 * of which engine happens to be playing. This plugin owns it independently.
 *
 * WHAT THIS IS NOT
 * ================
 * This does not give the WebView a MediaSession and does not enable background
 * playback. Android's WebView does not implement the Media Session Web API at
 * all, and YouTube's Developer Policies forbid playing "from a background
 * player … not displayed in the page, tab, or screen the user is viewing".
 *
 * Focus is the legitimate subset: every event here can only ever PAUSE or DUCK
 * us. Nothing in this file makes anything play. That is what keeps it on the
 * right side of the same licensing boundary `selectAdapter.ts` enforces.
 *
 * JS decides what to DO about a focus change — this only reports it, in the
 * same shape the rest of the bridge uses.
 */
@CapacitorPlugin(
    name = "AudioFocus",
    permissions = [
        // NOTHING IN THIS APP REQUESTED A RUNTIME PERMISSION BEFORE THIS.
        //
        // The manifest declared both and a comment claimed notifications were
        // "Requested at first playback of a background-capable track" — that
        // code did not exist. The consequences were silent and total:
        //
        //   POST_NOTIFICATIONS (API 33+): no grant means no notification, and
        //   a MediaSessionService with no notification means NO FOREGROUND
        //   SERVICE and no lock-screen controls at all.
        //
        //   RECORD_AUDIO: `MainActivity`'s WebChromeClient can only grant what
        //   the app process already holds, which its own comment says — so
        //   without the runtime grant that call is a no-op and `getUserMedia`
        //   fails as a generic NotAllowedError. Voice was broken inside the APK.
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS],
        ),
        Permission(
            alias = "microphone",
            strings = [Manifest.permission.RECORD_AUDIO],
        ),
    ],
)
class AudioFocusPlugin : Plugin() {

    companion object {
        const val ALIAS_NOTIFICATIONS = "notifications"
        const val ALIAS_MICROPHONE = "microphone"
    }


    private val audioManager: AudioManager
        get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    /** Held so the exact same object can release the focus it requested. */
    private var focusRequest: AudioFocusRequest? = null
    private var noisyReceiver: BroadcastReceiver? = null
    private var held = false

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            // Something else took over for good (another music app). The user
            // is not coming back to us on their own, so this is a full stop.
            AudioManager.AUDIOFOCUS_LOSS -> emit("loss")
            // A call, or a voice assistant. We should be able to resume.
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> emit("lossTransient")
            // A navigation prompt talking over us — quieten, do not stop.
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> emit("duck")
            AudioManager.AUDIOFOCUS_GAIN -> emit("gain")
        }
    }

    private fun emit(change: String) {
        notifyListeners("audioFocus", JSObject().put("change", change))
    }

    /**
     * Take audio focus.
     *
     * Called only when the JS side is about to play through an engine that does
     * NOT own the media session. Requesting while ExoPlayer is playing would
     * put two focus requesters in one process, fighting each other over the
     * same stream — which is why the caller checks `ownsMediaSession` first.
     */
    @PluginMethod
    fun request(call: PluginCall) {
        if (held) {
            call.resolve()
            return
        }
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()

        val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                // We handle ducking ourselves (JS lowers the volume) rather
                // than letting the system duck us: the YouTube iframe's volume
                // is ours to set, and system ducking cannot reach inside it.
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener(focusListener)
                .build()
            focusRequest = req
            audioManager.requestAudioFocus(req)
        } else {
            // minSdk is 24, so the deprecated overload is still reachable and
            // is the ONLY option on API 24-25. Guarded rather than dropped:
            // silently doing nothing on older devices would reintroduce the
            // exact bug this file fixes, on the phones least able to spare it.
            @Suppress("DEPRECATION")
            audioManager.requestAudioFocus(
                focusListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN,
            )
        }

        held = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        registerNoisyReceiver()
        call.resolve(JSObject().put("granted", held))
    }

    /**
     * Keep the screen on, or let it sleep — driven by JS.
     *
     * `MainActivity` used to set FLAG_KEEP_SCREEN_ON unconditionally in
     * `onCreate`, for a real reason: the primary device is a counter-top
     * tablet, and "a tablet that dims after 30 s has to be woken before every
     * interaction". That holds on a charger and does not hold on a phone on
     * battery, where the display is the largest drain an app can cause.
     *
     * The DECISION lives in JS (`wakeLockPolicy.ts`) because that is where the
     * charging state and the playing state already are; this only applies it.
     * Still window-scoped rather than a PowerManager wake lock, so it cannot
     * outlive the Activity or leak a flat battery if a crash skips a release.
     */
    @PluginMethod
    fun setKeepAwake(call: PluginCall) {
        val keep = call.getBoolean("keep") ?: true
        activity?.runOnUiThread {
            if (keep) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
        call.resolve()
    }

    /**
     * Ask for the notification permission, if it is needed and not yet granted.
     *
     * TIMING IS THE WHOLE DESIGN. Called at the first playback of a
     * background-capable track, NOT at launch: a permission prompt with no
     * context is the classic way to get a permanent denial, and on API 33+ a
     * denial here costs the lock-screen controls for good.
     *
     * Below API 33 there is no such permission and `getPermissionState`
     * reports granted, so this resolves without ever showing a dialog.
     */
    @PluginMethod
    fun ensureNotifications(call: PluginCall) {
        if (getPermissionState(ALIAS_NOTIFICATIONS) == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias(ALIAS_NOTIFICATIONS, call, "notificationsResult")
    }

    @PermissionCallback
    private fun notificationsResult(call: PluginCall) {
        val granted = getPermissionState(ALIAS_NOTIFICATIONS) == PermissionState.GRANTED
        // A denial must NEVER break playback — it costs the notification and
        // the lock-screen controls, and nothing else. Resolving (not rejecting)
        // keeps that a fact the caller can read rather than an error it has to
        // catch on a path that is otherwise working.
        call.resolve(JSObject().put("granted", granted))
    }

    /**
     * Ask for the microphone, on the tap that wants it.
     *
     * The WebView's own `getUserMedia` cannot trigger this — `MainActivity`'s
     * WebChromeClient can only grant what the process already holds, which is
     * why voice failed as a bare NotAllowedError with no dialog ever shown.
     */
    @PluginMethod
    fun ensureMicrophone(call: PluginCall) {
        if (getPermissionState(ALIAS_MICROPHONE) == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias(ALIAS_MICROPHONE, call, "microphoneResult")
    }

    @PermissionCallback
    private fun microphoneResult(call: PluginCall) {
        call.resolve(
            JSObject().put(
                "granted",
                getPermissionState(ALIAS_MICROPHONE) == PermissionState.GRANTED,
            ),
        )
    }

    /** Give focus back. Idempotent — a double release is not an error. */
    @PluginMethod
    fun abandon(call: PluginCall) {
        releaseFocus()
        call.resolve()
    }

    private fun releaseFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            focusRequest = null
        } else {
            @Suppress("DEPRECATION")
            audioManager.abandonAudioFocus(focusListener)
        }
        held = false
        unregisterNoisyReceiver()
    }

    /**
     * ACTION_AUDIO_BECOMING_NOISY — headphones unplugged, or Bluetooth
     * disconnected.
     *
     * A SEPARATE SIGNAL FROM FOCUS, and the reason this is not just a focus
     * listener: pulling headphones does not take audio focus away, so without
     * this the track keeps playing and switches to the phone speaker. In a
     * quiet room that is the single most embarrassing thing a music app can do,
     * and it is what `setHandleAudioBecomingNoisy(true)` already prevents on
     * the native path.
     */
    private fun registerNoisyReceiver() {
        if (noisyReceiver != null) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                    emit("becomingNoisy")
                }
            }
        }
        context.registerReceiver(
            receiver,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
        )
        noisyReceiver = receiver
    }

    private fun unregisterNoisyReceiver() {
        noisyReceiver?.let {
            try {
                context.unregisterReceiver(it)
            } catch (_: IllegalArgumentException) {
                // Already gone — unregistering twice throws rather than no-ops.
            }
        }
        noisyReceiver = null
    }

    override fun handleOnDestroy() {
        releaseFocus()
        super.handleOnDestroy()
    }
}
