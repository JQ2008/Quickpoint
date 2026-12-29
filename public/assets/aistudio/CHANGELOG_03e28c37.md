# Changelog

## [0.5.8] - 2026-12-28

### Fixed
- Removed malformed stray `.github/workflows/action lint` file (PR #18); workflow linting remains covered by `ci.yml`.

## [0.5.7] - 2026-12-28

### Changed
- `packages/audit_chain/src/chokepoint_audit/hmac_chain.py`: Added sentinel-backed env fallbacks for `CHOKEPOINT_AUDIT_HMAC_KEY`, `CHOKEPOINT_AUDIT_PREVIOUS_HMAC_KEYS`, and `CHOKEPOINT_AUDIT_CHAIN_STRICT_KEYED` in `verify_audit_chain` while preserving explicit keyword overrides (`5e34abc`).
- `packages/audit_chain/pyproject.toml`, `packages/audit_chain/MANIFEST.in`: Excluded `tests/` from `chokepoint_audit_chain` sdist tarballs so `pre_tag_check.py` passes cleanly.

### Added
- `packages/audit_chain/tests/test_verify_audit_chain_env_fallback.py`: Added 9 pytest cases covering env fallback, rotation, strict keyed enforcement, and explicit overrides.

## [0.5.6] - 2026-12-28

### Added
- `packages/audit_chain`: Added thin `chokepoint_audit.__main__` entrypoint delegating to `verify_cli.main(sys.argv[1:])` to support `python -m chokepoint_audit`.

### Changed
- `tests/test_audit_chain_multi_rotation_and_cli.py`: Aligned `_verify_log` and `_run_cli` helpers with `hmac_chain.verify_audit_chain`, `VerifyReport` fields, and actual `verify_cli` flags/environment variables.

### Security & Hygiene
- Completed Phase 21 baseline checks:
  - `bandit` full-repo scan (`2,634` LOC): `0` Medium/High findings, `7` Low/High-confidence findings reviewed and accepted (`B311` retry jitter in `connectors/base.py`; `B404`/`B603`/`B607` in `scripts/check_release_changelog.py` and `scripts/pre_tag_check.py`).
  - `scripts/check_workflows_and_lockfile.py`: YAML syntax OK, GitHub Actions SHA-pinned, lockfile check passed.
  - `pip-audit`: No known vulnerabilities found.

## [0.5.5] - 2026-12-28

### Changed
- Verified `chokepoint_audit.verify_cli` fail-closed `--strict-keyed` multi-key rotation (`CHOKEPOINT_AUDIT_PREVIOUS_HMAC_KEYS`) and `--key-summary` attribution using top-level `key_id` metadata (`active` vs. `retired`, `<unkeyed>` fallback).
- Cleaned untracked `packages/audit_chain` build/cache artifacts (`.egg-info`, `__pycache__`, `build/`) and confirmed `master` hygiene.

### Verification
- Confirmed `bandit -r src packages/audit_chain -ll` reported 0 issues across 506 scanned lines (`./src` absent).

## [0.5.4] - 2026-12-28

### Changed
- Wired `should_skip_for_dry_run` into the `sdist` audit step in `scripts/pre_tag_check.py`.
- Added dry-run skip coverage in `tests/test_pre_tag_check_dry_run.py`.

## [0.5.3] - 2026-12-28

### Changed
- Added `should_skip_for_dry_run` helper in `scripts/pre_tag_check.py` as part of Phase 19 dry-run short-circuiting work.
- Verified the full `pytest` suite (`105 passed, 3 skipped`) under strict Python 3.14 warning flags.

## [0.5.2] - 2026-12-28

### Added
- Added `packages/audit_chain/README.md` covering offline installation, CLI verification usage, and `sdist` layout expectations.

### Changed
- Registered `--dry-run` on `scripts/pre_tag_check.py` and added `tests/test_pre_tag_check_dry_run.py` to verify non-mutating git/tag behavior.

## [0.5.1] - 2026-12-27

### Changed
- Documented `v0.5.x` fail-closed `--strict-keyed` verification, multi-key rotation policy, and release guardrails in `SECURITY.md`.
- Pinned `actions/setup-python` SHA in `.github/workflows/release.yml` and gated `build-and-attach` on `pre-tag-guardrails`.
- Added `--dry-run` validation support to `scripts/pre_tag_check.py`.
- Verified Python 3.14.4 offline wheelhouse build, clean-venv `sdist` install, `bandit` (0 Medium/High), and `pip-audit`.

## [0.5.0] - 2026-12-27

### Added
- Unified pre-tag release check script (`scripts/pre_tag_check.py`) combining changelog `HEAD` validation, workflow YAML/lockfile checks, and isolated PEP 517 sdist tarball auditing for `packages/audit_chain`.
- `README.md` documentation for standardized `chokepoint_audit` CLI exit codes (`0`-`4`), fail-closed `--strict-keyed` multi-key rotation rules, and pre-tag verification.

### Verification
- Confirmed `pytest -W error::DeprecationWarning -W error::ResourceWarning` passed (103 passed, 3 skipped on Python 3.14.4).
- Confirmed `scripts/check_workflows_and_lockfile.py`, `pip check`, `bandit` (0 Medium/High findings), and `pip-audit -r requirements.lock --skip-editable` (no known vulnerabilities).

## [0.4.9] - 2026-12-27

### Added
- Pre-tag changelog guard (`scripts/check_release_changelog.py`) to verify that `CHANGELOG.md` contains a non-empty, non-`TBD` section matching the target tag and that `HEAD` already includes it via `git show` before tagging.
- Workflow YAML syntax validation (`check_workflow_yaml()`) integrated into `scripts/check_workflows_and_lockfile.py` to catch parse errors, missing `on` triggers, or empty `jobs` mappings across `.github/workflows/*.yml` and `*.yaml` before pushing.
- Multi-rotation (`3+` keys) HMAC-SHA-256 audit-chain boundary and CLI exit-code contract tests (`tests/test_audit_chain_multi_rotation_and_cli.py`), covering missing middle rotation keys, mismatched secrets on rotated `key_id` entries, missing/corrupt JSONL inputs, and fail-closed `--strict-keyed` behavior without keyring environment variables.

### Verification
- Verified `yaml.safe_load` cleanly on `ci.yml`, `lifecycle-smoke.yml`, and `release.yml`.
- Verified `scripts/check_release_changelog.py --require-head` extraction against `HEAD` (tested on `[0.4.8]`, 1,084 chars).
- Sdist tarball audit, upstream SHA/lockfile drift check, `bandit`, and `pip-audit` to be confirmed prior to tagging `v0.4.9`.

## [0.4.8] - 2026-12-27

### Added

- Key-rotation boundary test suite: Added `tests/test_audit_chain_key_rotation_boundaries.py` (4/4 passing under `-W error::DeprecationWarning -W error::ResourceWarning`), verifying previous-key acceptance across rotations, missing-fallback rejection, unknown `key_id` CLI rejection, mixed-mode `strict_keyed` rejection, and fail-closed behavior with no configured keys.

### Security & Maintenance

- Workflow pin alignment: Updated `.github/workflows/release.yml` to annotate `softprops/action-gh-release` (`4b16ca36ffa01f3b44351ceb81325d21f48602d5`) as `# v3.1.1` and pin `actions/attest` to `1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2`.
- Workspace metadata fix: Corrected `packages/ingest/pyproject.toml` dependency from `chokepoint-audit` to `chokepoint-audit-chain`, reinstalled editable metadata, and verified `pip check` reports no broken requirements.
- Release-gate verification: Re-verified `scripts/check_workflows_and_lockfile.py`, `bandit` (0 findings across 1,031 LOC), and `pip-audit -r requirements.lock --skip-editable` (no known vulnerabilities).

## [0.4.7] - 2026-12-27

### Added
- **Audit-chain edge-case test suite:** Added `tests/test_audit_chain_edge_cases.py` (7/7 new tests; 96/96 total passing in 14.31s under `-W error::DeprecationWarning -W error::ResourceWarning`), verifying fail-closed behavior via `python3 -m chokepoint_audit.verify_cli` against truncated JSONL lines, malformed JSON/UTF-8, non-object records, dropped entries, reordered entries, and replay/duplicate entries using `compute_entry_mac` fixtures.

### Security & Maintenance
- **Release-gate verification:** Re-verified `scripts/check_workflows_and_lockfile.py`, `bandit` (0 findings across 1,031 LOC), and `pip-audit -r requirements.lock --skip-editable` (no known vulnerabilities) ahead of `v0.4.7`.

## [0.4.6] - 2026-12-27

### Added
- **CI sdist & clean-venv import smoke test:** Added a `Verify sdist build and clean-venv import` step in `.github/workflows/ci.yml` to build the source tarball, inspect its contents, and verify `chokepoint_audit` imports from `site-packages` with `PYTHONPATH` unset.

### Changed
- **Offline-safe `SMOKE_VENV` wheelhouse:** Updated `.github/workflows/ci.yml` (`c238a08`) to stage `pip`, `setuptools`, and `wheel` in a temporary wheelhouse and build/install with `--no-index --find-links`.

### Security & Maintenance
- **Bandit triage in `scripts/run_desktop.py`:** Added narrow `# nosec B404` and `# nosec B603` annotations (`8983963`) after verifying loopback URL and binary resolution guards; `bandit` reports 0 findings (1,031 LOC).
- **Ignore `.cache/`:** Updated `.gitignore` (`5ab0149`) to ignore local `.cache/` artifacts.

## [0.4.5] - 2026-12-26

### Added
- **Fail-closed key-rotation CLI tests:** Added `tests/test_verify_cli_key_rotation_fail_closed.py` (4/4 passing under `-W error::DeprecationWarning -W error::ResourceWarning`) covering missing or mismatched rotation metadata.
- **CI wheel & clean-venv import smoke check:** Added a GitHub Actions step in `.github/workflows/ci.yml` to build the wheel, verify `chokepoint_audit/__init__.py` is present in the archive, install with `--no-deps` into an isolated virtual environment, and assert that `chokepoint_audit` resolves from `site-packages`.

### Fixed
- **Setuptools package discovery:** Scoped `[tool.setuptools.packages.find]` in `pyproject.toml` to `where = ["packages/audit_chain/src"]` with `include = ["chokepoint_audit*"]`, resolving flat-layout build failures and empty workspace wheels under `setuptools` >=84.2.1.

### Security & Maintenance
- **Workflow & lockfile guardrails:** Verified `scripts/check_workflows_and_lockfile.py`, SHA-pinned Actions v7 references (`checkout@v7.0.1`, `setup-python@v7.1.0`, `upload-artifact@v7.0.2`), and `requirements.lock` consistency ahead of follow-up `bandit` full-tree scans and `scripts/run_desktop.py` (`B310`) triage.

## [0.4.4] - 2026-12-26

### Added
- Added pytest coverage for `scripts/restore_drill.sh` in `tests/test_restore_drill_script.py` (PR #16, `8a9bc54`), validating checksummed SQLite restores, `.tar.gz` archive extraction with nested databases, rejection of corrupted SHA-256 manifests, and rejection of corrupted SQLite payloads with matching manifests (85/85 tests passing under `-W error::DeprecationWarning -W error::ResourceWarning`).

### Changed
- Bumped SHA-pinned GitHub Actions:
  - `actions/upload-artifact` from `5.0.0` to `7.0.2` (PR #1)
  - `actions/setup-python` from `6.3.0` to `7.1.0` (PR #2)
  - `actions/checkout` from `6.1.0` to `7.0.1` (PR #3)
- Updated Python dependency requirements:
  - `pytest` from `>=8.0.0` to `>=9.2.0` (PR #4)
  - `setuptools` from `>=68` to `>=84.2.1` (PR #5)
  - `bandit` from `>=1.7.0` to `>=1.9.4` (PR #6)
  - `httpx` from `>=0.27.0` to `>=0.29.0` (PR #7)
  - `fastapi` from `>=0.110.0` to `>=0.168.4` (PR #8)

# Changelog

All notable changes to **Chokepoint** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Documentation
- Added **Verifying Release Archives** section to `README.md` (`ed94e45`), documenting authenticated `gh release download` and `sha256sum -c SHA256SUMS.txt` verification (plus macOS `shasum -a 256 -c` guidance and private-repository notes).

## [0.4.3] - 2026-12-26

### Added
- Added automated restore-drill script (`scripts/restore_drill.sh`) verifying SHA-256 manifests, staging archives in a temp directory, and asserting `PRAGMA integrity_check == 'ok'`.
- Added multi-rotation `verify_cli --key-summary` lifecycle tests (`tests/test_verify_cli_key_summary_rotations.py`) covering `key_id`, `hmac_key_id`, and `kid`.

### Changed
- Wired standalone Phase 8 checks (`check_workflows_and_lockfile.py` and staged `systemd-analyze verify`) ahead of `pip-audit` in `.github/workflows/ci.yml`.
- Auto-extracted matching `CHANGELOG.md` release notes in `.github/workflows/release.yml`.

### Fixed
- Closed SQLite connections in FastAPI route handlers and tests to eliminate `ResourceWarning`s and `DeprecationWarning`s under strict `pytest` filters.

## [0.4.3] - 2026-12-26

### Added
- Added automated restore-drill script (`scripts/restore_drill.sh`) verifying SHA-256 manifests, staging archives in a temp directory, and asserting `PRAGMA integrity_check == 'ok'`.
- Added multi-rotation `verify_cli --key-summary` lifecycle tests (`tests/test_verify_cli_key_summary_rotations.py`) covering `key_id`, `hmac_key_id`, and `kid`.

### Changed
- Wired standalone Phase 8 checks (`check_workflows_and_lockfile.py` and staged `systemd-analyze verify`) ahead of `pip-audit` in `.github/workflows/ci.yml`.
- Auto-extracted matching `CHANGELOG.md` release notes in `.github/workflows/release.yml`.

### Fixed
- Closed SQLite connections in FastAPI route handlers and tests to eliminate `ResourceWarning`s and `DeprecationWarning`s under strict `pytest` filters.

## [0.3.2] - 2026-12-25

### Added
- Added `.github/workflows/release.yml` (`5782cf7`) to automatically build deterministic source archives (`chokepoint-<version>.tar.gz`) and `SHA256SUMS.txt` manifests on `v*.*.*` tag pushes and attach them to GitHub Releases.

### Verified
- Confirmed end-to-end release asset generation (`Release Assets` run `51775202894`), `CI` workflow run (`51775202826`), and checksum verification (`chokepoint-0.3.2.tar.gz: OK`).

## [0.3.1] - 2026-12-25

### Added
- Added opt-in HMAC-SHA-256 audit chaining (`chokepoint_audit.hmac_chain`), verification CLI (`chokepoint_audit.verify_cli`), and unit test coverage (`tests/test_audit_hmac_chain.py`).
- Added safe SQLite backup script with SHA-256 manifest generation.
- Added startup `schema_version` validation check.
- Extended `GET /health` payload with `version` and `uptime`.
- Attached deterministic `chokepoint-0.3.1.tar.gz` and `SHA256SUMS.txt` assets to the `v0.3.1` GitHub Release.

### Changed
- Upgraded GitHub Actions workflows to eliminate Node.js 20 deprecation warnings.
- Integrated `bandit` / `pip-audit` security checks into CI.

### Fixed
- Resolved `bandit` `B310` warning by validating explicit `http`/`https` URL schemes in `chokepoint_ingest/connectors/base.py`.

## [0.3.0] - 2026-12-25

### Added
- Documented **Operations & Troubleshooting** in `README.md`, covering the `GET /health` contract, `PYTHONPATH` parity, `httpx2` requirements for `TestClient`, and `.desktop` validation (`desktop-file-validate`).
- Added tag-triggered workflow verification for `v*.*.*` release tags and optional smoke job support for `verify_launch_lifecycle.sh`.
- Attached deterministic `chokepoint-0.3.0.tar.gz` and `SHA256SUMS.txt` assets to the `v0.3.0` GitHub Release.

### Fixed
- Updated `scripts/launch.sh status` to automatically unlink stale PID files so `verify_launch_lifecycle.sh` reports `OK`.

[Unreleased]: https://github.com/JQ2008/chokepoint/compare/v0.3.2...HEAD
[0.3.2]: https://github.com/JQ2008/chokepoint/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/JQ2008/chokepoint/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/JQ2008/chokepoint/releases/tag/v0.3.0

## [0.4.2] - 2026-12-26

### Added
- Hardening regression suite (`tests/test_phase8_hardening.py`) verifying 40-char SHA pinning in workflows, `requirements.lock` format/hashes, `chokepoint_audit.verify_cli --key-summary` fail-closed behavior, and `scripts/backup_db.sh --keep N` restore integrity (`PRAGMA integrity_check`).
- Release verification runbook notes covering pre-tag date stamping, `SHA256SUMS.txt`, and public vs. private attestation checks.

### Fixed
- Preserved `PYTHONPATH` in the `verify_cli` subprocess environment inside `tests/test_phase8_hardening.py`.

## [0.4.1] - 2026-12-25

### Security
- Added hash-pinned dependency lockfile (`requirements.lock`) and tightened CI lockfile validation.
- Added `pip-audit` vulnerability scanning to the CI workflow alongside `bandit`.
- Added key-ID summary reporting to `chokepoint_audit.verify_cli` to assist with HMAC key rotation audits.

### Operations & Reliability
- Added `systemd` service and timer templates for automated SQLite backups using `scripts/backup_db.sh --keep N`.

### CI & Release
- Added `.github/dependabot.yml` to track updates for Python dependencies and SHA-pinned GitHub Actions.
- Added build provenance attestation to `.github/workflows/release.yml` alongside `chokepoint-0.4.1.tar.gz` and `SHA256SUMS.txt`.

