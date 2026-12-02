package com.hearqa.music.player

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.MoreExecutors

/**
 * JS bridge to [MusicPlaybackService].
 *
 * Structurally modelled on hearqa-tv's `ExoPlayerPlugin`, but with everything
 * video stripped: no PlayerView, no display rect, no track selection, and no
 * permissive TrustManager (see the note in app/build.gradle).
 *
 * The QUEUE STAYS IN JAVASCRIPT. ExoPlayer holds exactly one MediaItem at a
 * time here. Mirroring a self-refilling radio queue into the native player
 * would create two sources of truth and guarantee desync; instead the OS's
 * next/previous buttons are forwarded to JS as `remoteCommand` events and the
 * JS singleton decides what plays next.
 */
@CapacitorPlugin(name = "NativeAudio")
class NativeAudioPlugin : Plugin() {

    private var controller: MediaController? = null
    private val main = Handler(Looper.getMainLooper())
    private var progressPoster: Runnable? = null

    /** Position updates. 250ms is smooth for a scrubber without being wasteful. */
    private val progressIntervalMs = 250L

    /**
     * A stream that buffers this long without producing anything is treated as
     * failed, so JS can escalate to the next source instead of leaving the user
     * on an infinite spinner. Carried over from the TV plugin, where an
     * unbounded buffering state was a real defect.
     */
    private val bufferingTimeoutMs = 20_000L
    private var bufferWatchdog: Runnable? = null

    override fun load() {
        val token = SessionToken(
            context,
            ComponentName(context, MusicPlaybackService::class.java),
        )
        val future = MediaController.Builder(context, token).buildAsync()
        future.addListener({
            controller = future.get()
            controller?.addListener(playerListener)
        }, MoreExecutors.directExecutor())

        // RECEIVER_NOT_EXPORTED: this only ever carries our own service's
        // button presses, and an exported receiver on API 34+ is both a
        // registration error and a surface other apps can poke.
        val filter = IntentFilter(MusicPlaybackService.ACTION_REMOTE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(remoteReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(remoteReceiver, filter)
        }
    }



    private val playerListener = object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) {
            when (state) {
                Player.STATE_BUFFERING -> {
                    emitStatus("buffering")
                    armBufferWatchdog()
                }
                Player.STATE_READY -> {
                    clearBufferWatchdog()
                    emitStatus(if (controller?.isPlaying == true) "playing" else "paused")
                    startProgress()
                }
                Player.STATE_ENDED -> {
                    clearBufferWatchdog()
                    stopProgress()
                    emitStatus("ended")
                }
                Player.STATE_IDLE -> clearBufferWatchdog()
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            emitStatus(if (isPlaying) "playing" else "paused")
            if (isPlaying) startProgress() else stopProgress()
        }

        override fun onPlayerError(error: PlaybackException) {
            clearBufferWatchdog()
            stopProgress()
            emitStatus("error", error.errorCodeName)
        }

        // NO `onMediaItemTransition` HANDLER, deliberately.
        //
        // There was one, and it inferred a "next" press from
        // `MEDIA_ITEM_TRANSITION_REASON_SEEK`. That hook reports what happened
        // to the PLAYLIST, not what the user pressed — and since this player
        // holds exactly one MediaItem, it was nearly meaningless: PREVIOUS
        // fired "next", a scrub could fire a spurious skip, and 4 of the 5
        // commands JS handles could never fire at all.
        //
        // Transport presses now arrive as a broadcast from the service, which
        // is where the button actually lands. See `MusicPlaybackService`.
    }

    /**
     * Transport presses from the lock screen, notification, headset, Bluetooth
     * or Android Auto.
     *
     * The SERVICE receives them (it owns the session) and rebroadcasts; this
     * plugin owns the bridge to JS. JS decides what plays next, because JS owns
     * the queue.
     */
    private val remoteReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            val command = intent?.getStringExtra(MusicPlaybackService.EXTRA_COMMAND)
            if (!command.isNullOrEmpty()) emitRemote(command)
        }
    }

    private fun armBufferWatchdog() {
        clearBufferWatchdog()
        val task = Runnable {
            // Re-verify: a fast recovery must not trip a false failure.
            if (controller?.playbackState == Player.STATE_BUFFERING) {
                emitStatus("error", "buffering_timeout")
            }
        }
        bufferWatchdog = task
        main.postDelayed(task, bufferingTimeoutMs)
    }

    private fun clearBufferWatchdog() {
        bufferWatchdog?.let { main.removeCallbacks(it) }
        bufferWatchdog = null
    }

    private fun startProgress() {
        stopProgress()
        val task = object : Runnable {
            override fun run() {
                val c = controller ?: return
                val duration = c.duration
                val data = JSObject()
                    .put("positionMs", c.currentPosition)
                    // C.TIME_UNSET surfaces as a negative; report 0 so JS shows
                    // "--:--" rather than a nonsense duration.
                    .put("durationMs", if (duration > 0) duration else 0L)
                notifyListeners("timeUpdate", data)
                main.postDelayed(this, progressIntervalMs)
            }
        }
        progressPoster = task
        main.post(task)
    }

    private fun stopProgress() {
        progressPoster?.let { main.removeCallbacks(it) }
        progressPoster = null
    }

    private fun emitStatus(status: String, message: String? = null) {
        val data = JSObject().put("status", status)
        if (message != null) data.put("message", message)
        notifyListeners("status", data)
    }

    private fun emitRemote(action: String) {
        notifyListeners("remoteCommand", JSObject().put("action", action))
    }

    @PluginMethod
    fun play(call: PluginCall) {
        val src = call.getString("src")
        if (src.isNullOrBlank()) {
            call.reject("src is required")
            return
        }
        // Defence in depth against the ToS boundary — selectAdapter.ts should
        // never route a YouTube source here, but this is not a mistake to leave
        // to a single check on the other side of a bridge.
        val host = runCatching { java.net.URI(src).host.orEmpty() }.getOrDefault("")
        if (host.endsWith("youtube.com") || host.endsWith("googlevideo.com") || host.endsWith("youtu.be")) {
            call.reject("YouTube sources cannot be played by the native engine")
            return
        }

        val metadata = MediaMetadata.Builder()
            .setTitle(call.getString("title") ?: "")
            .setArtist(call.getString("artist") ?: "")
            .apply {
                call.getString("artworkUrl")?.let { setArtworkUri(android.net.Uri.parse(it)) }
            }
            .build()

        val item = MediaItem.Builder()
            .setUri(src)
            .setMediaMetadata(metadata)
            .build()

        main.post {
            val c = controller
            if (c == null) {
                call.reject("player is not ready yet")
                return@post
            }
            c.setMediaItem(item)
            c.prepare()
            val startAt = call.getLong("startAtMs") ?: 0L
            if (startAt > 0) c.seekTo(startAt)
            c.play()
            call.resolve()
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) = onMain(call) { it.pause() }

    @PluginMethod
    fun resume(call: PluginCall) = onMain(call) { it.play() }

    @PluginMethod
    fun stop(call: PluginCall) = onMain(call) {
        it.stop()
        it.clearMediaItems()
        stopProgress()
    }

    @PluginMethod
    fun seek(call: PluginCall) {
        val positionMs = call.getLong("positionMs") ?: 0L
        onMain(call) { it.seekTo(positionMs) }
    }

    @PluginMethod
    fun setVolume(call: PluginCall) {
        val level = call.getFloat("level") ?: 1f
        onMain(call) { it.volume = level.coerceIn(0f, 1f) }
    }

    private inline fun onMain(call: PluginCall, crossinline body: (MediaController) -> Unit) {
        main.post {
            val c = controller
            if (c == null) {
                call.reject("player is not ready yet")
                return@post
            }
            body(c)
            call.resolve()
        }
    }

    override fun handleOnDestroy() {
        stopProgress()
        clearBufferWatchdog()
        try {
            context.unregisterReceiver(remoteReceiver)
        } catch (_: IllegalArgumentException) {
            // Never registered, or already gone — unregistering twice throws.
        }
        controller?.removeListener(playerListener)
        controller?.release()
        controller = null
        super.handleOnDestroy()
    }
}
