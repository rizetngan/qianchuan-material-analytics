# Optional local OCR setup for Windows.
# Requires Python 3.9+ and an internet connection for package/model downloads.
$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$pythonCommand = Get-Command python -ErrorAction Stop
$pythonVersion = & $pythonCommand.Source -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
$versionParts = $pythonVersion.Split('.')
if ([int]$versionParts[0] -lt 3 -or ([int]$versionParts[0] -eq 3 -and [int]$versionParts[1] -lt 9)) {
  throw "Python 3.9 or newer is required. Found $pythonVersion"
}

$venvPython = Join-Path $projectRoot '.venv-ocr\Scripts\python.exe'
if (-not (Test-Path $venvPython)) {
  & $pythonCommand.Source -m venv (Join-Path $projectRoot '.venv-ocr')
}

& $venvPython -m pip install --upgrade pip
& $venvPython -m pip install paddlepaddle==3.2.0 -i https://www.paddlepaddle.org.cn/packages/stable/cpu/
& $venvPython -m pip install -r (Join-Path $PSScriptRoot 'ocr-requirements.txt')
& $venvPython -c "import paddle; from paddleocr import PaddleOCR; print('PaddlePaddle', paddle.__version__); print('PaddleOCR ready')"

Write-Host 'OCR runtime installed. First OCR run may download model weights.'
