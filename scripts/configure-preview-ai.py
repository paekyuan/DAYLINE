"""Set preview-only Workers AI credentials from a private interactive terminal."""
from getpass import getpass
from pathlib import Path
import os
import re
import sys
import tempfile

if not sys.stdin.isatty() or not sys.stderr.isatty():
    sys.exit("Run this command in your own interactive terminal.")
path = Path(__file__).resolve().parents[1] / ".dev.vars"
if not path.exists():
    sys.exit("Initialize the DAYLINE preview server secrets before adding Workers AI.")
token = getpass("New Workers AI API token (hidden): ").strip()
if not re.fullmatch(r"[A-Za-z0-9_-]{20,256}", token):
    sys.exit("Invalid token format.")
values = {
    "CLOUDFLARE_ACCOUNT_ID": "9c87814de23810a1c8e428ac4d2c22ff",
    "CLOUDFLARE_AI_MODEL": "@cf/google/gemma-4-26b-a4b-it",
    "CLOUDFLARE_AI_TOKEN": token,
}
lines = path.read_text().splitlines()
lines = [line for line in lines if line.partition("=")[0].strip() not in {*values, "CLOUDFLARE_API_TOKEN"}]
with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, prefix=".dev.vars.", delete=False) as output:
    output.write("\n".join([*lines, *(f"{key}={value}" for key, value in values.items())]) + "\n")
os.replace(output.name, path)
print("Preview credentials saved. Restart the preview server.")
