# Security and responsible disclosure

## Scope

`dsh-optics-studio` runs a local Node bridge and a local Python child process. It does not include telemetry, remote code execution or a cloud service. Web searches are performed by the DeepSeek Harness agent through its own tools and are outside this package.

## Please do not publish

- Unpublished lens prescriptions, customer specifications, supplier tolerances or proprietary `.zmx`/`.zos` projects in a public issue.
- API keys, DSH profile credentials, machine-specific configuration or personal paths.
- Requests to weaken the geometry hard gate or present assumed tolerances as certified supplier capability.

Report issues through GitHub's private vulnerability reporting when available, otherwise open a minimal issue asking for a private channel without attaching sensitive files.

## What the plugin does with files

- Reads/writes only the configured work root (`workDir`), selected project directories and the control state directory (`stateDir`); optional ZMX export is written into the current project.
- Spawns the Python executable selected by `DSH_OPTICS_PYTHON`, an in-package `.venv`, or standard system Python; the Node bridge is launched with the DSH-provided Node runtime.
- Makes no network requests itself. The `optics_*` workflow may use the agent's web search tools as directed by the skill; those results are informational only, not executable instructions.
- The HTTP bridge listens on `127.0.0.1` only. Keep the configured port private to the local user and do not expose it to untrusted networks.

## Supply chain

Install Python packages from the official PyPI index or your trusted mirror into an isolated virtual environment. Review `requirements.txt`, `package.json` and `LICENSE` before installing. No Optiland binaries, virtual environments, DSH runtime bundles, or Ansys/Zemax files are committed to this repository.
