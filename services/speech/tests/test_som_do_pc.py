"""Anel e cortes sem Windows nem modelo."""
import os
import sys
import unittest
from unittest.mock import Mock, patch

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from night_speech.som_do_pc import Anel, TAXA, reconhecer  # noqa: E402


class TestSom(unittest.TestCase):
    def test_som_sem_fala(self):
        modelo = Mock()
        modelo.transcribe.return_value = ([], None)
        with patch("night_speech.som_do_pc.emitir") as emitir:
            reconhecer(modelo, np.ones(TAXA, "f") * .03, 5000, 6000)
            emitir.assert_called_once_with("trecho", inicio=5000, fim=6000, texto="")

    def test_anel(self):
        anel = Anel()
        for i in range(301):
            anel.juntar(np.full(TAXA, i, "f"))
        self.assertIsNone(anel.ler(0, TAXA))
        self.assertEqual(anel.ler(TAXA, TAXA + 1)[0], 1)
        np.testing.assert_array_equal(anel.ler(300 * TAXA - 1, 300 * TAXA + 1), [299, 300])

    def test_pausa_limite_e_pedido(self):
        anel = Anel()
        silencio = np.zeros(TAXA // 2, "f")
        fala = np.ones(TAXA, "f") * .003
        self.assertIsNone(anel.juntar(silencio))
        self.assertIsNone(anel.fechar())
        self.assertIsNone(anel.juntar(fala))
        self.assertEqual(anel.juntar(silencio), (8000, 24000))
        for _ in range(9):
            self.assertIsNone(anel.juntar(fala))
        self.assertEqual(anel.juntar(fala), (32000, 192000))
        anel.juntar(fala)
        self.assertEqual(anel.fechar(), (192000, 208000))
        self.assertIsNone(anel.fechar())


if __name__ == "__main__":
    unittest.main()
