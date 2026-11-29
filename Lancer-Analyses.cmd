@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "PYTHON_MANAGER_AUTOMATIC_INSTALL=false"
pushd "%~dp0" || goto dossier_inaccessible

set "test_python=import sys; raise SystemExit(sys.version_info < (3, 13))"
set "commande=py -3"
py -3 -c "%test_python%" >nul 2>&1
if not errorlevel 1 goto lancer
set "commande=python"
python -c "%test_python%" >nul 2>&1
if not errorlevel 1 goto lancer

echo Installez Python 3.14, puis relancez Analyses.
set "resultat=1"
goto terminer

:lancer
%commande% -B serve.py %*
set "resultat=%errorlevel%"
if not "%resultat%"=="0" echo Le serveur Analyses s'est termine avec une erreur.

:terminer
popd
if not "%resultat%"=="0" if "%~1"=="" pause
exit /b %resultat%

:dossier_inaccessible
echo Impossible d'ouvrir le dossier Analyses.
if "%~1"=="" pause
exit /b 1
