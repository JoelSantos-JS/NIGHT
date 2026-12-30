"""Som da saída padrão do Windows. JSON por linha, tempos Unix em milissegundos."""
import ctypes as c
import json
import os
import queue
import sys
import threading
import time
import uuid
from contextlib import ExitStack, contextmanager

import numpy as np

TAXA = 16000
P = c.c_void_p


class Anel:
    def __init__(self):
        self.dados = np.zeros(300 * TAXA, "f")
        self.fim = 0
        self.inicio = self.ultimo = None
        self.pico = 0
        self.trava = threading.Lock()

    def ler(self, inicio, fim):
        with self.trava:
            if inicio < self.fim - len(self.dados):
                return None
            i = inicio % len(self.dados)
            return np.concatenate((self.dados[i:i + fim - inicio], self.dados[:max(0, i + fim - inicio - len(self.dados))]))

    def juntar(self, x):
        n = len(x)
        with self.trava:
            i = self.fim % len(self.dados)
            cabe = min(n, len(self.dados) - i)
            self.dados[i:i + cabe] = x[:cabe]
            self.dados[:n - cabe] = x[cabe:]
            self.fim += n
        rms = float(np.sqrt(np.mean(x * x)))
        if rms > max(0.00001, self.pico * 0.025):
            if self.inicio is None:
                self.inicio = self.fim - n
            self.ultimo = self.fim
            self.pico = max(self.pico, rms)
        if self.inicio is not None and (self.fim - self.ultimo >= TAXA // 2 or self.fim - self.inicio >= 10 * TAXA):
            return self.fechar()

    def fechar(self):
        if self.inicio is None:
            return None
        bloco = self.inicio, self.ultimo
        self.inicio = self.ultimo = None
        self.pico = 0
        return bloco


# WASAPI em modo compartilhado, só leitura. Todos os objetos COM ficam na thread da captura.
def guid(valor):
    return (c.c_ubyte * 16).from_buffer_copy(uuid.UUID(valor).bytes_le)


def metodo(obj, indice, *tipos):
    v = c.cast(obj, c.POINTER(c.POINTER(P)))[0][indice]
    f = c.WINFUNCTYPE(c.HRESULT, P, *tipos)(v)
    return lambda *args: f(obj, *args)


def objeto(pilha):
    p = P()
    pilha.callback(lambda: p and metodo(p, 2)())
    return p


def dispositivo(en, pilha):
    dev = objeto(pilha)
    metodo(en, 4, c.c_int, c.c_int, P)(0, 0, c.byref(dev))
    nome = c.c_wchar_p()
    metodo(dev, 5, P)(c.byref(nome))
    try:
        return dev, nome.value
    finally:
        c.windll.ole32.CoTaskMemFree(nome)


@contextmanager
def caixas(en):
    with ExitStack() as pilha:
        dev, nome = dispositivo(en, pilha)
        cli = objeto(pilha)
        metodo(dev, 3, P, c.c_uint, P, P)(guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), 23, None, c.byref(cli))
        fm = c.POINTER(c.c_ushort)()
        metodo(cli, 8, P)(c.byref(fm))
        pilha.callback(c.windll.ole32.CoTaskMemFree, fm)
        tag, canais, taxa, bits = fm[0], fm[1], fm[2] + (fm[3] << 16), fm[7]
        if tag == 0xfffe:
            tag = fm[12]  # SubFormat de WAVEFORMATEXTENSIBLE
        tipo = {(3, 32): np.float32, (1, 16): np.int16, (1, 32): np.int32}.get((tag, bits))
        if tipo is None:
            raise ValueError("Formato de áudio da saída incompatível.")
        metodo(cli, 3, c.c_int, c.c_uint, c.c_longlong, c.c_longlong, P, P)(0, 0x20000, 20000000, 0, fm, None)
        cap = objeto(pilha)
        metodo(cli, 14, P, P)(guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), c.byref(cap))
        prox = metodo(cap, 5, P)
        pegar = metodo(cap, 3, P, P, P, P, P)
        soltar = metodo(cap, 4, c.c_uint)
        metodo(cli, 10)()
        pilha.callback(metodo(cli, 11))

        def ler():
            n, flags, dados = c.c_uint(), c.c_uint(), P()
            while True:
                prox(c.byref(n))
                if not n.value:
                    break
                pegar(c.byref(dados), c.byref(n), c.byref(flags), None, None)
                try:
                    if flags.value & 2:
                        x = np.zeros(n.value, "f")
                    else:
                        raw = c.string_at(dados, n.value * canais * bits // 8)
                        x = np.frombuffer(raw, tipo).reshape(-1, canais).mean(1, dtype="f")
                        if tag == 1:
                            x /= 2 ** (bits - 1)
                finally:
                    soltar(n.value)
                if taxa == 48000 and len(x) % 3 == 0:
                    yield x.reshape(-1, 3).mean(1)
                else:
                    yield np.interp(np.arange(0, len(x), taxa / TAXA), np.arange(len(x)), x).astype("f")

        yield nome, ler


def bloqueada():
    u = c.windll.user32
    u.OpenInputDesktop.restype = P
    d = u.OpenInputDesktop(0, False, 1)
    if not d:
        return True
    try:
        nome = c.create_unicode_buffer(256)
        return not u.GetUserObjectInformationW(P(d), 2, nome, c.sizeof(nome), c.byref(c.c_uint())) or nome.value != "Default"
    finally:
        u.CloseDesktop(P(d))


def emitir(tipo, **dados):
    print(json.dumps(dict(tipo=tipo, **dados)), flush=True)


def reconhecer(modelo, x, inicio, fim):
    x *= 0.7 / np.max(np.abs(x))
    # multilingual detecta o idioma em cada bloco. O valor inicial evita outra
    # passagem pelo encoder só para descobrir o idioma antes de começar.
    falas, _ = modelo.transcribe(x, language="pt", multilingual=True, beam_size=1, temperature=0,
                                 condition_on_previous_text=False, vad_filter=True,
                                 vad_parameters=dict(min_silence_duration_ms=400))
    falou = False
    for f in falas:
        if f.text.strip() and f.avg_logprob > -1 and f.no_speech_prob < 0.85:
            emitir("trecho", inicio=min(fim, inicio + round(f.start * 1000)),
                   fim=min(fim, inicio + round(f.end * 1000)), texto=f.text.strip())
            falou = True
    if not falou:
        emitir("trecho", inicio=inicio, fim=fim, texto="")


def transcrever(anel, fila, base):
    try:
        os.environ.setdefault("HF_HOME", "D:/NIGHT-data/hf-py")
        os.environ["HF_HUB_OFFLINE"] = "1"
        from faster_whisper import WhisperModel

        modelo = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True)
        emitir("modelo")
        while True:
            pedido = fila.get()
            if isinstance(pedido, int):
                emitir("fechado", id=pedido)
                continue
            a, b = pedido
            x = anel.ler(a, b)
            if x is not None:
                reconhecer(modelo, x, base + round(a / 16), base + round(b / 16))
                del x  # não segure uma cópia do último bloco enquanto espera o próximo
    except Exception:
        emitir("erro", aviso="Falhou a transcrição local do som do computador.")
        os._exit(1)


def entrada(pedidos):
    try:
        for linha in sys.stdin:
            pedido = json.loads(linha)
            if "fechar" in pedido:
                pedidos.put(int(pedido["fechar"]))
    finally:
        os._exit(0)  # O pai saiu, mesmo se o modelo ainda estiver carregando.


def executar():
    c.windll.kernel32.SetPriorityClass(P(-1), 0x4000)  # abaixo do normal
    anel, fila, pedidos = Anel(), queue.SimpleQueue(), queue.SimpleQueue()
    threading.Thread(target=entrada, args=(pedidos,), daemon=True).start()
    ole = c.OleDLL("ole32")
    ole.CoInitializeEx(None, 0)
    with ExitStack() as pilha:
        pilha.callback(c.windll.ole32.CoUninitialize)
        en = objeto(pilha)
        ole.CoCreateInstance(guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), None, 23,
                             guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), c.byref(en))
        inicio = None
        falhas = 0
        while True:
            if bloqueada():
                return emitir("bloqueada")
            try:
                with caixas(en) as (nome, ler):
                    if inicio is None:
                        inicio = time.monotonic()
                        base = round(time.time() * 1000)
                        emitir("pronto")
                        threading.Thread(target=transcrever, args=(anel, fila, base), daemon=True).start()
                    conferir = time.monotonic() + 0.5
                    while True:
                        agora = time.monotonic()
                        if agora >= conferir:
                            if bloqueada():
                                return emitir("bloqueada")
                            with ExitStack() as tmp:
                                if dispositivo(en, tmp)[1] != nome:
                                    break
                            conferir = agora + 0.5
                        # A última fração da fala ainda pode estar a caminho da saída.
                        fechar = not pedidos.empty()
                        if fechar:
                            time.sleep(0.05)
                        for x in ler():
                            if bloco := anel.juntar(x):
                                fila.put(bloco)
                        # Sem pacotes a saída está quieta. Dê margem a um pacote atrasado.
                        falta = int((agora - inicio - 0.05) * TAXA) - anel.fim
                        if falta > 0:
                            if bloco := anel.juntar(np.zeros(min(falta, TAXA), "f")):
                                fila.put(bloco)
                        if fechar:
                            if bloco := anel.fechar():
                                fila.put(bloco)
                            while not pedidos.empty():
                                fila.put(pedidos.get())
                        falhas = 0
                        time.sleep(0.03)
            except OSError:
                falhas += 1
                if falhas >= 3:
                    raise
                time.sleep(0.25)


if __name__ == "__main__":
    try:
        executar()
    except (OSError, ValueError) as erro:
        emitir("erro", aviso=str(erro) if isinstance(erro, ValueError) else "Não encontrei uma saída de som disponível no Windows.")
        sys.exit(1)
