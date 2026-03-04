# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Open-source governance baseline:
  - `LICENSE` (MIT)
  - `CONTRIBUTING.md`
  - `CODE_OF_CONDUCT.md`
  - `SECURITY.md`
  - GitHub CI workflow and issue/PR templates
- Security default hardening for webhook ingress:
  - Non-local deployment requires webhook token/verify token for high-risk endpoints
  - Local development exception for loopback-only debugging
- Security regression tests for webhook token policies

### Changed
- `onboard --interactive` now supports `wsToken` and `webhookToken` prompts
- README now includes governance and security deployment guidance
- Default gateway config explicitly includes `wsToken` and `webhookToken`

## [0.1.0] - 2026-02-27

### Added
- Initial distilled OpenBot release
- Single-process gateway (HTTP + WebSocket)
- Multi-channel adapter architecture
- Session routing, queueing, and JSONL persistence
- Agent streaming and tool-call loop
- Core CLI commands and onboarding flow
