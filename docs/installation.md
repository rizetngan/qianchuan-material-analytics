# Installation

## Node.js workflow

1. Install Node.js 20+ and Git.
2. Clone the repository.
3. Run npm ci.
4. Run npx playwright install chromium.
5. Copy the example environment and JSON config files.
6. Run npm run check and npm run dev -- preflight.

## Optional OCR runtime on Windows

The OCR worker uses PaddleOCR 3.x. Python 3.9+ is required.

~~~powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-ocr.ps1
~~~

The setup script creates .venv-ocr, installs the PaddlePaddle CPU runtime and PaddleOCR, then verifies the imports. Model weights are downloaded on first use.

For GPU installation, follow the official [PaddleOCR installation guide](https://www.paddleocr.ai/v3.3.1/en/version3.x/installation.html) and select a PaddlePaddle build compatible with the machine's operating system and GPU driver.
