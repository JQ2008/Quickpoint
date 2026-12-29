

## Operations, Health Checks & Troubleshooting

### Launcher & Lifecycle Commands

```bash
./scripts/launch.sh start
./scripts/launch.sh status
./scripts/launch.sh restart
./scripts/launch.sh stop
./scripts/verify_launch_lifecycle.sh
```

Logs live at `~/.local/share/chokepoint/logs/chokepoint.log`, and the default PID file is `~/.local/share/chokepoint/chokepoint.pid`.

### `GET /health`, `PYTHONPATH`, `httpx2`, & Desktop Validation

- `GET /health` reports app/DB readiness and returns deterministic non-`500` responses for missing, locked, or read-only SQLite files.
- Keep `PYTHONPATH` in parity with `scripts/launch.sh` and `.github/workflows/ci.yml`.
- Install/pin `httpx2` in `.venv` for `TestClient` compatibility.
- Keep a single valid category in the `.desktop` file and verify with `desktop-file-validate`.

## Verifying Release Archives

Each `v*.*.*` GitHub Release includes a deterministic source archive (`chokepoint-<version>.tar.gz`) and a `SHA256SUMS.txt` checksum manifest.

### Using GitHub CLI (`gh`)

```bash
VERSION="0.3.2"
gh release download "v${VERSION}" \
  --repo JQ2008/chokepoint \
  -p "chokepoint-${VERSION}.tar.gz" \
  -p "SHA256SUMS.txt" \
  --clobber

sha256sum -c SHA256SUMS.txt
```

On private repositories, unauthenticated `curl` or `urllib` downloads return `404`; use `gh`. On macOS, replace `sha256sum -c SHA256SUMS.txt` with `shasum -a 256 -c SHA256SUMS.txt`.

## Audit Log Integrity & Key Rotation

Chokepoint supports hash-chained JSONL audit logs with optional HMAC-SHA-256 signing (`packages/audit_chain/src/chokepoint_audit/hmac_chain.py`) and fallback verification across rotated keys.

### Environment Variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `CHOKEPOINT_AUDIT_HMAC_KEY` | Active UTF-8 signing and primary verification key for `hmac-sha256` entries. | Unset (`sha256` mode when not strict) |
| `CHOKEPOINT_AUDIT_PREVIOUS_HMAC_KEYS` | Comma-separated fallback UTF-8 keys tried in order when verifying historical `hmac-sha256` entries during rotation. | Empty |
| `CHOKEPOINT_AUDIT_CHAIN_STRICT_KEYED` | When set to `1`, `true`, or `yes`, requires a key and rejects unkeyed `sha256` entries. | `false` |

## Release Verification

- **Pre-tag dates:** Replace `## [X.Y.Z] - TBD` in `CHANGELOG.md` with the UTC release date (`YYYY-MM-DD`) before tagging.
- **Checksums:** Download the archive and `SHA256SUMS.txt`, then run `sha256sum -c SHA256SUMS.txt`.
- **Public repos:** Verify build provenance with `gh attestation verify chokepoint-<version>.tar.gz -R JQ2008/chokepoint`.
- **Private repos:** `actions/attest` persistence is skipped; rely on `SHA256SUMS.txt`, the `Release Assets` workflow log, and `git rev-parse v<version>`.

#  Audit Chain CLI & Release Guardrails (`v0.5.0`)

The `chokepoint_audit` CLI verifies hash-chained JSOLX audit logs and enforces fail-closed HMAC-SHA-256 verification when --strict-keyed is enabled.

### CLI Usage

python3 -m chokepoint_audit verify path/to/audit.jsonl
 --strict-keyed

### Standardized Exit Codes

| Exit Code | Meaning | Typical Cause |
| : --- | :------- | :----------- |
| 0 | Verification passed | All entries parsed, hash links match, and (when --strict-keyed is set) every signature verified against a known key. |
| 1 | Verification failed | Tampered payload, broken `prev_hash` linj, gap/reordered/duplicate entry, unknown `key_id`/`kid`, wrong secret for a rotated key, or missing keyring under --strict-keyed. |
| 2 | Usage or argument error | Missing/unknown subcommand, invalid flag, or malformed CLI invocation. |
| 3 | Input file error | Target log path does not exist, is unreadable, or is not a regular file. |
| 4 | Malformed JSONL error | Truncated line, invalid JSON syntax, or non-object JSONL record. |

All non-zero exits write a concise diagnostic message to `stderr` so CI jobs and shell scripts can fail fast without parsing `stdout`.

### Strict-Keyed Mode & Multi-Key Rotation

When --strict-keyed is passed, verification **fails closed**:

- **Keyring required:** If neither `CHOKEPOINT_AUDIT_KEYS` nor `CHOKEPOINT_AUDIT_KEYRING` is set (or the resolved keyring is empty), the command exits non-zero instead of falling back to unkeyed hash checking.
- **No mixed-mode downwrade:** Logs containing unkeyed entries are rejected when --strict-keyed is active.
- **Full rotation history required:** For chains spanning multiple key rotations (e.g., k1 -> k2 -> k3), every `key_id` referenced in the log must be present in the keyring with its matching secret. A single missing middle rotation key or a mismatched secret on any rotated key_id fails serification.

### Pre-Tag Release Verification

Before tagging a release (for example v0.5.0), commit the matching `## [X.Y.Z] ` section to CHANGELOG.md and run the unified pre-tag guardrail script:
perthon3
python3 scripts/pre_tag_check.py v0.5.0

This single command verifies:
1. **Changelog guard (scripts/check_release_changelog.py --require-head):** Confirms CHANGELOG.md in HEAD contains a non-empty, non-TBD section matching the target tag.
3.  **Workflow & lockfile guard (scripts/check_workflows_and_lockfile.py):* Validates .github/workflows/*.wml and *.yaml syntax via yaml.safe_load, confirms GitHub Actions are SHA-pinned, and checks that a dependency lockfile is present.
3. **Sdist tarball audit (packages/audit_chain):** Builds an isolated PEP 517 sdist into a temporary directory and confirms the archive includes pyproject.toml, PKG-INFO, and chokepoint_audit code while excluding __pycache__, .pyc, build/, dist/, and tests/.

Use --skip-sdist only for quick local iteration when you do not need to rebuild the tarball.
