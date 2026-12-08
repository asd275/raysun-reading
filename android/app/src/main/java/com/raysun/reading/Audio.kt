package com.raysun.reading

import android.media.MediaPlayer

object Audio {
    private var player: MediaPlayer? = null
    var playingId: String? = null

    fun play(id: String, url: String, onStart: (String) -> Unit, onDone: () -> Unit) {
        stop()
        playingId = id
        onStart(id)
        try {
            val mp = MediaPlayer()
            player = mp
            mp.setDataSource(url)
            mp.setOnPreparedListener { it.start() }
            mp.setOnCompletionListener {
                playingId = null
                onDone()
                it.release()
                if (player == it) player = null
            }
            mp.setOnErrorListener { p, _, _ ->
                playingId = null
                onDone()
                p.release()
                if (player == p) player = null
                true
            }
            mp.prepareAsync()
        } catch (e: Exception) {
            playingId = null
            onDone()
        }
    }

    fun stop() {
        try {
            player?.let { if (it.isPlaying) it.stop(); it.release() }
        } catch (_: Exception) {}
        player = null
        playingId = null
    }
}
