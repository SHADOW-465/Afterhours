"""Transcribe one video with faster-whisper and print JSON lines. Runs as its own low-priority process,
so the app stays responsive and the model's memory is freed when it ends.

usage: python speech_worker.py <file> <model> <threads> <ffmpeg>
Audio is decoded with the app's ffmpeg (PyAV 19 breaks faster-whisper's own decoder).
output: {"seg": [start, end, text]} ... then {"done": {...}}  or {"error": "..."}
"""
import json
import sys
import time


def _watch_parent():
    """Exit if the engine that started us is gone (e.g. the app was force-closed)."""
    import os
    import threading
    import time
    ppid = os.getppid()

    def loop():
        import ctypes
        k = ctypes.windll.kernel32
        while True:
            time.sleep(5)
            h = k.OpenProcess(0x1000, False, ppid)  # PROCESS_QUERY_LIMITED_INFORMATION
            code = ctypes.c_ulong()
            alive = bool(h) and k.GetExitCodeProcess(h, ctypes.byref(code)) and code.value == 259  # STILL_ACTIVE
            if h:
                k.CloseHandle(h)
            if not alive:
                os._exit(0)
    threading.Thread(target=loop, daemon=True).start()


def main():
    _watch_parent()
    path, model, threads, ffmpeg = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
    try:
        import subprocess
        import numpy as np
        from faster_whisper import WhisperModel
        raw = subprocess.run([ffmpeg, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
                             capture_output=True, creationflags=0x08000000).stdout
        audio = np.frombuffer(raw, dtype=np.float32)
        del raw
        if not audio.size:
            print(json.dumps({"done": {"duration": 0, "lang": None, "speech": 0, "words": 0, "secs": 0, "no_audio": True}}), flush=True)
            return
        t0 = time.time()
        m = WhisperModel(model, device="cpu", compute_type="int8", cpu_threads=threads)
        lang = "en" if model.endswith(".en") else None
        segs, info = m.transcribe(audio, vad_filter=True, beam_size=1, language=lang,
                                  condition_on_previous_text=False, vad_parameters={"min_silence_duration_ms": 700})
        speech = words = 0
        for s in segs:
            text = s.text.strip()
            if not text:
                continue
            speech += s.end - s.start
            words += len(text.split())
            print(json.dumps({"seg": [round(s.start, 2), round(s.end, 2), text]}), flush=True)
        print(json.dumps({"done": {"duration": info.duration, "lang": info.language, "speech": round(speech, 1),
                                   "words": words, "secs": round(time.time() - t0, 1)}}), flush=True)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"error": str(e)[:300]}), flush=True)


if __name__ == "__main__":
    main()
