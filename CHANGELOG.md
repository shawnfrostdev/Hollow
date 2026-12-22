# Changelog

Changes that people using Hollow will notice, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.1] - 2026-12-22

### Changed

- Hollow is now open source under the MIT license.
- Hollow runs on newer versions of its Python packages.

### Fixed

- The website no longer accepts look-alike addresses such as
  `youtube.com.evil.com`. Hollow already refused to download from them.
- The setup file no longer contains the user name of the Mac that built it.

## [1.0.0] - 2026-12-22

The first stable release.

### Added

- Chrome extension with a download bar on YouTube, Instagram and Pinterest.
- Website for pasting a link and choosing a format.
- H.264 video wherever a site has it. Other formats are converted, up to 8K.
- Audio as MP3 or WAV.
- One-command install for Macs. Hollow starts at login and restarts if it
  crashes.
- Automatic updates. A version that won't start is rolled back.

[Unreleased]: https://github.com/shawnfrostdev/Hollow/compare/v2...HEAD
[1.0.1]: https://github.com/shawnfrostdev/Hollow/compare/v1...v2
[1.0.0]: https://github.com/shawnfrostdev/Hollow/releases/tag/v1
