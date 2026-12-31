"""Transcrição de vídeo (fase 7 do guia dos bots): áudio inteiro, com tempo por trecho.

Diferente do Listener da voz ao vivo: não descarta voz que não é do Joel, não para em 60 s e não apaga trecho de
baixa confiança (marca). Roda uma vez por arquivo e sai:

    python -m night_speech.transcrever <audio.wav> [--idioma pt] [--motor local|groq] [--modelo small]

Saída (stdout, uma linha JSON):
    {"motor": "...", "idioma": "pt", "duracao": 123.4, "segmentos": [{"inicio": 0.0, "fim": 2.1, "texto": "...",
     "baixa_confianca": false}], "ms": 1234}

Motor local (padrão): faster-whisper no CPU, modelo NIGHT_TRANSCRICAO_WHISPER (padrão small, o mesmo da voz).
Motor groq: só com --motor groq e chave (GROQ_API_KEY ou ~/.groq/api_key); o áudio sai do PC e é pago
(cerca de US$ 0,04 por hora de áudio no whisper-large-v3-turbo). Erros vão para stderr; a chave nunca aparece.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

os.environ.setdefault("HF_HOME", "D:/NIGHT-data/hf-py")
if os.environ.get("NIGHT_SPEECH_OFFLINE") == "1":
    os.environ["HF_HUB_OFFLINE"] = "1"

MODELO_LOCAL = os.environ.get("NIGHT_TRANSCRICAO_WHISPER", "small")
MODELO_GROQ = os.environ.get("NIGHT_TRANSCRICAO_GROQ_MODEL", "whisper-large-v3-turbo")
THREADS = int(os.environ.get("NIGHT_WHISPER_THREADS", str(max(1, (os.cpu_count() or 4) - 1))))
# Trecho com logprob médio abaixo disso fica marcado (não apagado): o resumo sabe que pode estar errado.
LIMITE_CONFIANCA = float(os.environ.get("NIGHT_TRANSCRICAO_MIN_LOGPROB", "-1.0"))
MAX_GROQ_BYTES = 24 * 1024 * 1024


def segmento(inicio: float, fim: float, texto: str, avg_logprob: float | None, no_speech: float | None) -> dict | None:
    """Normaliza um trecho; None quando é só silêncio ou vazio."""
    t = " ".join((texto or "").split())
    if not t:
        return None
    if no_speech is not None and no_speech > 0.9 and (avg_logprob is None or avg_logprob < -1.0):
        return None
    baixa = avg_logprob is not None and avg_logprob < LIMITE_CONFIANCA
    return {"inicio": round(max(0.0, inicio), 2), "fim": round(max(inicio, fim), 2), "texto": t, "baixa_confianca": baixa}


def som(arquivo: str):
    """Lê o áudio em 16 kHz mono. Não usa o leitor do faster-whisper: o PyAV novo não aceita a opção que ele passa."""
    import numpy as np

    try:
        import soundfile
        from scipy.signal import resample_poly

        dados, taxa = soundfile.read(arquivo, dtype="float32", always_2d=True)
        mono = dados.mean(axis=1)
        return mono if taxa == 16000 else resample_poly(mono, 16000, taxa).astype("float32")
    except Exception:  # noqa: BLE001
        pass  # WebM (gravação do navegador), M4A, MP4: o soundfile não lê
    import av

    conversor = av.AudioResampler(format="flt", layout="mono", rate=16000)
    partes = []
    with av.open(arquivo) as c:
        for pacote in c.demux(audio=0):
            try:
                quadros = pacote.decode()
            except av.error.InvalidDataError:
                continue  # pedaço estragado não perde o resto
            for q in quadros:
                partes += [x.to_ndarray().reshape(-1) for x in conversor.resample(q)]
        if partes:
            partes += [x.to_ndarray().reshape(-1) for x in conversor.resample(None)]
    return np.concatenate(partes) if partes else np.zeros(0, dtype="float32")


def local(arquivo: str, idioma: str | None, modelo: str) -> dict:
    from faster_whisper import WhisperModel

    def abrir(nome: str):
        # O modelo que já está no disco abre sem consultar a internet. Só o que falta é baixado.
        try:
            return WhisperModel(nome, device="cpu", compute_type="int8", cpu_threads=THREADS, local_files_only=True)
        except (OSError, ValueError):
            return WhisperModel(nome, device="cpu", compute_type="int8", cpu_threads=THREADS)

    try:
        m = abrir(modelo)
    except (RuntimeError, MemoryError):
        modelo = "base"
        m = abrir(modelo)
    segs, info = m.transcribe(som(arquivo), language=idioma, vad_filter=True, beam_size=5, condition_on_previous_text=False)
    out = [s for s in (segmento(x.start, x.end, x.text, x.avg_logprob, x.no_speech_prob) for x in segs) if s]
    return {"motor": f"faster-whisper:{modelo}", "idioma": info.language, "duracao": round(info.duration, 2), "segmentos": out}


def groq(arquivo: str, idioma: str | None) -> dict:
    import requests

    from night_speech.groq import groq_key

    chave = groq_key()
    if not chave:
        raise RuntimeError("sem chave do Groq (GROQ_API_KEY ou ~/.groq/api_key)")
    if os.path.getsize(arquivo) > MAX_GROQ_BYTES:
        raise RuntimeError("áudio grande demais para o Groq (25 MB); use o motor local")
    data = {"model": MODELO_GROQ, "response_format": "verbose_json", "temperature": "0"}
    if idioma:
        data["language"] = idioma
    with open(arquivo, "rb") as f:
        r = requests.post("https://api.groq.com/openai/v1/audio/transcriptions", headers={"Authorization": f"Bearer {chave}"},
                          data=data, files={"file": (os.path.basename(arquivo), f.read())}, timeout=300)
    if r.status_code != 200:
        raise RuntimeError(f"Groq respondeu {r.status_code}: {r.text[:200]}")
    j = r.json()
    out = [s for s in (segmento(x.get("start", 0), x.get("end", 0), x.get("text", ""), x.get("avg_logprob"), x.get("no_speech_prob"))
                       for x in j.get("segments") or []) if s]
    return {"motor": f"groq:{MODELO_GROQ}", "idioma": j.get("language"), "duracao": j.get("duration"), "segmentos": out}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="night_speech.transcrever")
    p.add_argument("arquivo")
    p.add_argument("--idioma", default=None)
    p.add_argument("--motor", choices=["local", "groq"], default="local")
    p.add_argument("--modelo", default=MODELO_LOCAL)
    a = p.parse_args(argv)
    if not os.path.isfile(a.arquivo):
        print(f"arquivo não existe: {a.arquivo}", file=sys.stderr)
        return 2
    t = time.perf_counter()
    try:
        r = groq(a.arquivo, a.idioma) if a.motor == "groq" else local(a.arquivo, a.idioma, a.modelo)
    except ImportError as e:
        print(f"falta biblioteca ({e.name}): instale o serviço de voz (services/speech/README.md)", file=sys.stderr)
        return 3
    except Exception as e:  # noqa: BLE001
        print(str(e)[:300], file=sys.stderr)
        return 1
    r["ms"] = round((time.perf_counter() - t) * 1000)
    # Só ASCII: no Windows a saída sem tela não é UTF-8 e os acentos chegavam quebrados.
    sys.stdout.write(json.dumps(r) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
