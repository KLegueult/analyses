"""Ouvrir une source Windows relativement au handle du dossier de confiance."""

import ctypes
from ctypes import wintypes
import msvcrt
import ntpath
import os
import stat


_GENERIC_READ = 0x80000000
_SHARE_ALL = 0x00000007  # FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
_OPEN_EXISTING = 3
_FILE_FLAG_BACKUP_SEMANTICS = 0x02000000
_FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000
_FILE_ATTRIBUTE_TAG_INFO = 9
_OBJ_CASE_INSENSITIVE = 0x00000040
_FILE_GENERIC_READ = 0x00120089
_FILE_SYNCHRONOUS_IO_NONALERT = 0x00000020
_FILE_OPEN_REPARSE_POINT = 0x00200000


class _UnicodeString(ctypes.Structure):
    _fields_ = [("length", wintypes.USHORT), ("maximum_length", wintypes.USHORT),
                ("buffer", wintypes.LPWSTR)]


class _ObjectAttributes(ctypes.Structure):
    _fields_ = [("length", wintypes.ULONG), ("root", wintypes.HANDLE),
                ("name", ctypes.POINTER(_UnicodeString)), ("attributes", wintypes.ULONG),
                ("security_descriptor", wintypes.LPVOID), ("security_quality_of_service", wintypes.LPVOID)]


class _IoStatusBlock(ctypes.Structure):
    _fields_ = [("status_or_pointer", wintypes.LPVOID), ("information", ctypes.c_size_t)]


_kernel = ctypes.WinDLL("kernel32", use_last_error=True)
_kernel.CreateFileW.argtypes = (
    wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
    wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
)
_kernel.CreateFileW.restype = wintypes.HANDLE
_kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
_kernel.CloseHandle.restype = wintypes.BOOL
_kernel.GetFileInformationByHandleEx.argtypes = (
    wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD,
)
_kernel.GetFileInformationByHandleEx.restype = wintypes.BOOL

_nt = ctypes.WinDLL("ntdll")
_nt.NtOpenFile.argtypes = (
    ctypes.POINTER(wintypes.HANDLE), wintypes.ULONG, ctypes.POINTER(_ObjectAttributes),
    ctypes.POINTER(_IoStatusBlock), wintypes.ULONG, wintypes.ULONG,
)
_nt.NtOpenFile.restype = wintypes.LONG
_nt.RtlNtStatusToDosError.argtypes = (wintypes.LONG,)
_nt.RtlNtStatusToDosError.restype = wintypes.ULONG


def _attributes(handle):
    info = (wintypes.DWORD * 2)()  # FILE_ATTRIBUTE_TAG_INFO
    if not _kernel.GetFileInformationByHandleEx(handle, _FILE_ATTRIBUTE_TAG_INFO, info, ctypes.sizeof(info)):
        raise ctypes.WinError(ctypes.get_last_error())
    if info[0] & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError("Les liens et points de réanalyse ne sont pas admis pour les publications.")
    return info[0]


def _open_relative(directory, part):
    encoded = part.encode("utf-16-le")
    size = len(encoded) + 2
    if size > 0xFFFF:
        raise ValueError("Chemin de publication trop long.")
    name = ctypes.create_string_buffer(encoded, size)
    relative = _UnicodeString(size - 2, size, ctypes.cast(name, wintypes.LPWSTR))
    attributes = _ObjectAttributes(ctypes.sizeof(_ObjectAttributes), directory, ctypes.pointer(relative),
                                   _OBJ_CASE_INSENSITIVE, None, None)
    handle = wintypes.HANDLE()
    status = _nt.NtOpenFile(ctypes.byref(handle), _FILE_GENERIC_READ, ctypes.byref(attributes),
                            ctypes.byref(_IoStatusBlock()), _SHARE_ALL,
                            _FILE_SYNCHRONOUS_IO_NONALERT | _FILE_OPEN_REPARSE_POINT)
    if status < 0:
        raise ctypes.WinError(_nt.RtlNtStatusToDosError(status))
    return handle.value


def open_source(folder, parts):
    if any(ntpath.isreserved(part) for part in parts):
        raise ValueError("Nom de fichier de publication réservé sous Windows.")
    path = os.path.abspath(folder)
    if not path.startswith("\\\\?\\"):
        path = "\\\\?\\UNC\\" + path[2:] if path.startswith("\\\\") else "\\\\?\\" + path
    handle = _kernel.CreateFileW(path, _GENERIC_READ, _SHARE_ALL, None, _OPEN_EXISTING,
                                 _FILE_FLAG_BACKUP_SEMANTICS | _FILE_FLAG_OPEN_REPARSE_POINT, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        # Le drapeau protège le dernier composant, d’où l’ouverture un nom à la fois.
        for part in parts:
            if not _attributes(handle) & stat.FILE_ATTRIBUTE_DIRECTORY:
                raise NotADirectoryError("Un élément du chemin de publication n’est pas un dossier.")
            child = _open_relative(handle, part)
            _kernel.CloseHandle(handle)
            handle = child
        if _attributes(handle) & stat.FILE_ATTRIBUTE_DIRECTORY:
            raise IsADirectoryError("Le chemin de publication désigne un dossier.")
        descriptor = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY | os.O_NOINHERIT)
    except BaseException:
        _kernel.CloseHandle(handle)
        raise
    return descriptor
