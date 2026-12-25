# Realtime Key Changer

A Chrome/Edge extension for learning songs on YouTube:

- **Real-time pitch shifting** (±12 semitones, with fine tuning in cents), without changing the speed and without downloading the video.
- **A-B loop** to repeat a section.
- **On-screen chords** (experimental): detects major and minor chords from the audio that is playing.

All audio is processed locally in the browser. The interface is available in English and Brazilian Portuguese, following the browser's language.

## Installation

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.
4. Open or reload a YouTube video and click the extension icon.

## Loop shortcuts (on the video page)

| Key | Action |
| --- | ------ |
| `[` | Mark the start of the section |
| `]` | Mark the end and start repeating |
| `\` | Turn the loop on/off |

## Files

- `shifter.js` — pitch shifter (WSOLA + resampling), runs in an AudioWorklet.
- `chords.js` — chromagram and matching against major/minor triads.
- `content.js` — connects the video's audio to the shifter and the chord detector.
- `loop.js` — A-B loop and shortcuts.
- `popup.html` / `popup.js` — the extension's interface.
- `_locales/` — interface text in English (`en`) and Brazilian Portuguese (`pt_BR`).
- `icons/` — extension icons.

## License

[MIT](LICENSE)
