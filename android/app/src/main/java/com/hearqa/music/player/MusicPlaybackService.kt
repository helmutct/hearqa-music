package com.hearqa.music.player

import android.content.Intent
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * Background audio.
 *
 * WHY A SERVICE AT ALL
 * ====================
 * The previous app played through a YouTube iframe inside the WebView. Android
 * suspends a backgrounded WebView, so audio stopped the moment the screen
 * locked — in a music app. A foreground service cannot rescue audio owned by a
 * suspended WebView either; the fix has to move playback OUT of the browser
 * engine entirely. That is this class: the service (not the Activity) owns the
 * ExoPlayer, so playback survives backgrounding, and Media3 renders the
 * lock-screen / notification controls for us.
 *
 * Note we do NOT hand-roll a Notification. `MediaSessionService` ships a
 * `MediaNotification.Provider` that builds and updates it from the session
 * state — hand-rolling it is the usual way this goes wrong.
 *
 * LICENSING BOUNDARY
 * ==================
 * This engine may only ever receive direct audio URLs we are licensed to play
 * (Jamendo / Internet Archive / LibriVox). YouTube's Terms of Service forbid
 * extracting stream URLs and forbid background playback of embedded content,
 * so a YouTube source must never reach here. `selectAdapter.ts` routes every
 * YouTube envelope to the iframe adapter first, and `NativeAudioPlugin.play()`
 * rejects YouTube hosts outright. Two independent checks, because one mistake
 * here is a ToS violation and a Play Store risk.
 */
class MusicPlaybackService : MediaSessionService() {

    companion object {
        /**
         * How a transport press reaches JS.
         *
         * The SERVICE receives the button (it owns the session) but the PLUGIN
         * owns the bridge to JS, and they are separate objects with no direct
         * reference — the plugin connects as a `MediaController`, which is a
         * client, not an owner. A local broadcast is the smallest thing that
         * carries an intent between them without either holding the other
         * alive.
         */
        const val ACTION_REMOTE = "com.hearqa.music.REMOTE_COMMAND"
        const val EXTRA_COMMAND = "command"
        const val REMOTE_NEXT = "next"
        const val REMOTE_PREVIOUS = "previous"
    }


    private var mediaSession: MediaSession? = null

    override fun onCreate() {
        super.onCreate()

        val player = ExoPlayer.Builder(this)
            // handleAudioFocus=true: duck for navigation prompts, pause for
            // calls, and resume afterwards — the behaviour users expect from
            // every other music app.
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                /* handleAudioFocus = */ true,
            )
            // Pause when headphones are unplugged, rather than blasting the
            // track out of the phone speaker.
            .setHandleAudioBecomingNoisy(true)
            // Keep CPU + wifi alive while playing so a locked screen doesn't
            // stall the stream.
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        // THE QUEUE LIVES IN JAVASCRIPT, so next/previous must be QUESTIONS,
        // not actions.
        //
        // ExoPlayer holds exactly one MediaItem here (mirroring a
        // self-refilling radio queue would create two sources of truth), so it
        // believes it has nothing to skip to and hides the next/previous
        // buttons entirely. Worse, the plugin used to infer a "next" press from
        // `onMediaItemTransition(REASON_SEEK)` — a signal that reports what
        // happened to the PLAYLIST, not what the user pressed. With one item
        // that is nearly meaningless: previous fired "next", a scrub could fire
        // a spurious skip, and 4 of the 5 commands JS handles were unreachable.
        //
        // `ForwardingPlayer` fixes both halves at the source: it ADVERTISES the
        // two commands so the OS renders the buttons, and intercepts them so
        // the press is forwarded to JS — which owns the order — instead of
        // being executed against an empty timeline.
        val forwarding = object : ForwardingPlayer(player) {
            override fun getAvailableCommands(): Player.Commands =
                super.getAvailableCommands()
                    .buildUpon()
                    .addAll(
                        Player.COMMAND_SEEK_TO_NEXT,
                        Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                        Player.COMMAND_SEEK_TO_PREVIOUS,
                        Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                    )
                    .build()

            override fun seekToNext() = remote(REMOTE_NEXT)
            override fun seekToNextMediaItem() = remote(REMOTE_NEXT)
            override fun seekToPrevious() = remote(REMOTE_PREVIOUS)
            override fun seekToPreviousMediaItem() = remote(REMOTE_PREVIOUS)
        }

        mediaSession = MediaSession.Builder(this, forwarding).build()
    }

    /** Hand a transport press to whoever owns the queue. */
    private fun remote(command: String) {
        sendBroadcast(
            Intent(ACTION_REMOTE)
                .putExtra(EXTRA_COMMAND, command)
                // Explicit package: an implicit broadcast is both blocked on
                // API 34+ and visible to other apps.
                .setPackage(packageName),
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? =
        mediaSession

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Swiping the app away while PAUSED should stop the service. Without
        // this the user is left with a zombie notification for a player that
        // is not going to play anything.
        val player = mediaSession?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        super.onDestroy()
    }
}
