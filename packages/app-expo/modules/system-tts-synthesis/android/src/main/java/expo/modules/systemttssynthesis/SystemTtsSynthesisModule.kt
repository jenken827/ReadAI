package expo.modules.systemttssynthesis

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.util.Locale
import java.util.UUID

/**
 * Function arguments must be Expo `Record`s (or primitives): the bridge has no converter for
 * plain Kotlin classes and fails the whole call before our body runs.
 */
class SynthesisOptions : Record {
  @Field
  var rate: Double? = null

  @Field
  var pitch: Double? = null

  @Field
  var language: String? = null

  @Field
  var voice: String? = null
}

class SystemTtsSynthesisModule : Module() {
  private class PendingRequest(
    val text: String,
    val options: SynthesisOptions,
    val promise: Promise,
  )

  private val pendingRequests = ArrayDeque<PendingRequest>()
  private val pendingPromises = mutableMapOf<String, Promise>()
  private val pendingVoicePromises = ArrayDeque<Promise>()
  private var tts: TextToSpeech? = null
  private var ready = false
  private var failedInit = false
  private var initError: String? = null
  private var initTimeoutPosted = false
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("SystemTtsSynthesis")

    // Engine start-up is deferred to the first call: creating it while the module object is
    // being built throws if the React context is not attached yet, and takes the whole call
    // down with a native stack trace instead of a readable error.
    OnDestroy {
      mainHandler.removeCallbacksAndMessages(null)
      failPending(CodedException("System TTS synthesis module destroyed"))
      pendingVoicePromises.clear()
      tts?.shutdown()
      tts = null
      ready = false
    }

    AsyncFunction("getVoices") { promise: Promise ->
      if (failedInit) {
        promise.resolve(emptyList<Map<String, Any?>>())
        return@AsyncFunction
      }
      val error = ensureTts()
      if (error != null) {
        promise.resolve(emptyList<Map<String, Any?>>())
        return@AsyncFunction
      }
      if (ready) {
        promise.resolve(getVoiceRecords())
      } else {
        pendingVoicePromises.add(promise)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("synthesizeToFile") { text: String, options: SynthesisOptions, promise: Promise ->
      if (text.isBlank()) {
        promise.reject(CodedException("Text is empty"))
        return@AsyncFunction
      }
      if (text.length > TextToSpeech.getMaxSpeechInputLength()) {
        promise.reject(CodedException("Text exceeds Android TextToSpeech input limit"))
        return@AsyncFunction
      }
      if (failedInit) {
        promise.reject(CodedException(initError ?: "Android TextToSpeech is unavailable"))
        return@AsyncFunction
      }

      val error = ensureTts()
      if (error != null) {
        promise.reject(CodedException(error))
        return@AsyncFunction
      }
      val request = PendingRequest(text, options, promise)
      if (!ready) {
        pendingRequests.add(request)
        return@AsyncFunction
      }
      synthesize(request)
    }.runOnQueue(Queues.MAIN)
  }

  /** Must be called on the main thread. Returns an error message when the engine is unusable. */
  private fun ensureTts(): String? {
    if (failedInit) return initError ?: "Android TextToSpeech is unavailable"
    if (tts != null) return null

    val context = appContext.reactContext ?: appContext.currentActivity
    if (context == null) {
      failedInit = true
      initError = "Android TextToSpeech needs an application context"
      return initError
    }

    return try {
      tts = TextToSpeech(context) { status -> handleInitResult(status) }
      armInitTimeout()
      null
    } catch (error: Throwable) {
      failedInit = true
      initError = "Android TextToSpeech initialization failed: ${error.javaClass.simpleName}: ${error.message}"
      tts = null
      initError
    }
  }

  private fun armInitTimeout() {
    if (initTimeoutPosted) return
    initTimeoutPosted = true
    mainHandler.postDelayed({
      if (ready || failedInit) return@postDelayed
      failedInit = true
      initError = "Android TextToSpeech did not become ready"
      tts?.shutdown()
      tts = null
      failPending(CodedException(requireNotNull(initError)))
      while (pendingVoicePromises.isNotEmpty()) {
        pendingVoicePromises.removeFirst().resolve(emptyList<Map<String, Any?>>())
      }
    }, INIT_TIMEOUT_MS)
  }

  private fun handleInitResult(status: Int) {
    if (status != TextToSpeech.SUCCESS) {
      failedInit = true
      initError = "Android TextToSpeech initialization failed: $status"
      tts = null
      failPending(CodedException(requireNotNull(initError)))
      return
    }

    ready = true
    failedInit = false
    initError = null
    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(utteranceId: String) = Unit

      override fun onDone(utteranceId: String) {
        val promise = pendingPromises.remove(utteranceId) ?: return
        promise.resolve(utteranceId)
      }

      override fun onStop(utteranceId: String, interrupted: Boolean) {
        val promise = pendingPromises.remove(utteranceId) ?: return
        promise.reject(CodedException("System TTS synthesis stopped"))
      }

      @Deprecated("Deprecated in Java")
      override fun onError(utteranceId: String) {
        val promise = pendingPromises.remove(utteranceId) ?: return
        promise.reject(CodedException("System TTS synthesis failed"))
      }

      override fun onError(utteranceId: String, errorCode: Int) {
        val promise = pendingPromises.remove(utteranceId) ?: return
        promise.reject(CodedException("System TTS synthesis failed: $errorCode"))
      }
    })

    while (pendingVoicePromises.isNotEmpty()) {
      pendingVoicePromises.removeFirst().resolve(getVoiceRecords())
    }

    flushPendingRequests()
  }

  private fun failPending(error: CodedException) {
    while (pendingRequests.isNotEmpty()) {
      pendingRequests.removeFirst().promise.reject(error)
    }
    val inFlight = pendingPromises.values.toList()
    pendingPromises.clear()
    inFlight.forEach { it.reject(error) }
  }

  private fun getVoiceRecords(): List<Map<String, Any?>> {
    return try {
      tts?.voices?.map { voice ->
        mapOf(
          "identifier" to voice.name,
          "name" to voice.name,
          "language" to voice.locale.toLanguageTag(),
          "quality" to if (voice.quality > Voice.QUALITY_NORMAL) "Enhanced" else "Default",
        )
      } ?: emptyList()
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun flushPendingRequests() {
    while (pendingRequests.isNotEmpty()) {
      synthesize(pendingRequests.removeFirst())
    }
  }

  private fun synthesize(request: PendingRequest) {
    val engine = tts
    if (engine == null || !ready) {
      pendingRequests.add(request)
      return
    }

    try {
      applyOptions(engine, request.options)
      val cacheDir = requireNotNull(appContext.reactContext?.cacheDir)
      val file = File(cacheDir, "readai-system-tts-${UUID.randomUUID()}.wav")
      val fileUri = file.toURI().toString()
      pendingPromises[fileUri] = request.promise

      val result = engine.synthesizeToFile(request.text, Bundle(), file, fileUri)
      if (result != TextToSpeech.SUCCESS) {
        pendingPromises.remove(fileUri)
        request.promise.reject(CodedException("TextToSpeech.synthesizeToFile failed: $result"))
      }
    } catch (error: Exception) {
      request.promise.reject(CodedException(error.message ?: "System TTS synthesis failed"))
    }
  }

  private fun applyOptions(engine: TextToSpeech, options: SynthesisOptions) {
    options.rate?.let { engine.setSpeechRate(it.toFloat()) }
    options.pitch?.let { engine.setPitch(it.toFloat()) }

    options.language?.let { language ->
      val locale = Locale.forLanguageTag(language)
      val result = engine.isLanguageAvailable(locale)
      if (result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED) {
        engine.language = locale
      }
    }

    options.voice?.let { voiceName ->
      val voice = engine.voices?.firstOrNull { it.name == voiceName }
      if (voice != null) engine.voice = voice
    }
  }

  private companion object {
    /** Android's TTS service can take a few seconds to bind on cold start. */
    const val INIT_TIMEOUT_MS = 10_000L
  }
}
