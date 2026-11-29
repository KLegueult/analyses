"""Compatibilité et confinement de la lecture des fichiers de Protocoles."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from serveur.publications import _file


class PublicationFileTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name).resolve()
        self.root = self.folder / "racine"
        self.outside = self.folder / "externe"
        self.root.mkdir()
        self.outside.mkdir()
        (self.outside / "rapport.txt").write_bytes(b"hors racine")

    def read(self, *parts, limit=1024):
        with _file(self.root, parts, limit) as stream:
            return stream.read()

    def test_reads_unicode_path_in_binary_mode_and_rejects_large_files(self):
        directory = self.root / "Données de l’étude"
        directory.mkdir()
        path = directory / "résultats.txt"
        content = b"resultats\r\n\x1a\xff"
        path.write_bytes(content)
        self.assertEqual(self.read(directory.name, path.name, limit=len(content)), content)
        with self.assertRaises(ValueError):
            self.read(directory.name, path.name, limit=len(content) - 1)

    def test_reports_absence_and_rejects_directory_as_file(self):
        (self.root / "dossier").mkdir()
        for parts in (("absent.txt",), ("absent", "rapport.txt")):
            with self.subTest(parts=parts), self.assertRaises(FileNotFoundError):
                self.read(*parts)
        with self.assertRaises((ValueError, OSError)):
            self.read("dossier")

    def test_rejects_invalid_path_components(self):
        for parts in (
            (), ("",), (".", "rapport.txt"), ("..", "externe", "rapport.txt"),
            ("externe/rapport.txt",), (r"externe\rapport.txt",), (r"C:\rapport.txt",),
            ("rapport.txt:flux",), ("rapport.txt.",), ("rapport.txt ",),
        ):
            with self.subTest(parts=parts), self.assertRaises(ValueError):
                self.read(*parts)

    def test_rejects_symbolic_links_to_files_and_directories(self):
        source = self.root / "rapport.txt"
        source.write_bytes(b"dans la racine")
        file_link = self.root / "fichier.txt"
        directory_link = self.root / "dossier"
        try:
            file_link.symlink_to(source)
            directory_link.symlink_to(self.outside, target_is_directory=True)
        except OSError as error:
            if os.name == "nt" and error.winerror == 1314:
                self.skipTest("Windows interdit la création de liens symboliques pour ce compte.")
            raise
        for parts, content in (
            ((file_link.name,), b"dans la racine"),
            ((directory_link.name, "rapport.txt"), b"hors racine"),
        ):
            with self.subTest(parts=parts):
                self.assertEqual(self.root.joinpath(*parts).read_bytes(), content)
                with self.assertRaises((ValueError, OSError)):
                    self.read(*parts)

    @unittest.skipUnless(os.name == "nt", "Les jonctions NTFS nécessitent Windows.")
    def test_rejects_directory_junction(self):
        junction = self.root / "jonction"
        subprocess.run(
            ["cmd.exe", "/d", "/c", "mklink", "/j", str(junction.relative_to(self.folder)), self.outside.name],
            cwd=self.folder, check=True, capture_output=True, timeout=10,
        )
        self.addCleanup(junction.rmdir)
        self.assertTrue(junction.is_junction())
        self.assertEqual((junction / "rapport.txt").read_bytes(), b"hors racine")
        with self.assertRaises((ValueError, OSError)):
            self.read(junction.name, "rapport.txt")
