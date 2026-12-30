"""Transcrição de vídeo sem modelo: só as regras do trecho e a linha de comando.
Roda: services/speech/.venv/Scripts/python -m pytest services/speech/tests  (ou só python este arquivo)."""
import io
import json
import os
import sys
from contextlib import redirect_stderr, redirect_stdout

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from night_speech import transcrever  # noqa: E402


def test_trecho_normalizado_marcado_e_silencio_fora():
    assert transcrever.segmento(1.234, 2.5, "  olá   mundo ", -0.3, 0.1) == {"inicio": 1.23, "fim": 2.5, "texto": "olá mundo", "baixa_confianca": False}
    assert transcrever.segmento(0, 1, "talvez", -1.6, 0.2)["baixa_confianca"] is True  # marca, não apaga
    assert transcrever.segmento(0, 1, "   ", -0.1, 0.0) is None
    assert transcrever.segmento(0, 1, "obrigado", -1.5, 0.95) is None  # alucinação no silêncio


def test_le_o_webm_que_o_navegador_grava():
    import tempfile

    import av
    import numpy as np

    arq = os.path.join(tempfile.mkdtemp(), "g.webm")
    with av.open(arq, "w") as c:
        faixa = c.add_stream("libopus", rate=48000, layout="mono")
        tom = (np.sin(np.arange(48000) * 0.05) * 0.5).astype("float32").reshape(1, -1)
        for i in range(0, 48000, 960):
            q = av.AudioFrame.from_ndarray(tom[:, i:i + 960].copy(), format="flt", layout="mono")
            q.sample_rate, q.pts = 48000, i
            c.mux(faixa.encode(q))
        c.mux(faixa.encode(None))
    lido = transcrever.som(arq)
    assert not isinstance(lido, str) and abs(len(lido) - 16000) < 800 and abs(lido).max() > 0.3


def test_motor_local_com_whisper_falso():
    class Seg:
        def __init__(self, a, b, t, lp=-0.2, ns=0.0):
            self.start, self.end, self.text, self.avg_logprob, self.no_speech_prob = a, b, t, lp, ns

    class Info:
        language, duration = "pt", 12.0

    class Modelo:
        def __init__(self, *a, **k):
            pass

        def transcribe(self, arquivo, **k):
            assert k["vad_filter"] is True
            return iter([Seg(0, 3, "gancho forte"), Seg(3, 6, " "), Seg(6, 9, "compre agora", -1.3)]), Info()

    import types
    sys.modules["faster_whisper"] = types.SimpleNamespace(WhisperModel=Modelo)
    ler, transcrever.som = transcrever.som, lambda a: a
    try:
        r = transcrever.local("x.wav", None, "small")
    finally:
        transcrever.som = ler
    assert r["motor"] == "faster-whisper:small" and r["idioma"] == "pt"
    assert [s["texto"] for s in r["segmentos"]] == ["gancho forte", "compre agora"]
    assert r["segmentos"][1]["baixa_confianca"] is True


def test_linha_de_comando():
    err = io.StringIO()
    with redirect_stderr(err):
        assert transcrever.main(["/nao/existe.wav"]) == 2
    assert "não existe" in err.getvalue()
    import tempfile
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
        caminho = f.name
    out = io.StringIO()
    original = transcrever.local
    transcrever.local = lambda a, i, m: {"motor": "falso", "idioma": i, "duracao": 1.0, "segmentos": []}
    try:
        with redirect_stdout(out):
            assert transcrever.main([caminho, "--idioma", "en"]) == 0
    finally:
        transcrever.local = original
        os.unlink(caminho)
    r = json.loads(out.getvalue())
    assert r["idioma"] == "en" and "ms" in r


if __name__ == "__main__":
    test_trecho_normalizado_marcado_e_silencio_fora()
    test_le_o_webm_que_o_navegador_grava()
    test_motor_local_com_whisper_falso()
    test_linha_de_comando()
    print("ok")
