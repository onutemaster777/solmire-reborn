# SolMiRe Reborn - a MIDI processing tool straight from your browser

SolMiRe Reborn is a self-hosted, song processing tool that allows you upload MIDI files straight from your browser, with over 40 custom soundfonts and features. When the original website suddenly went offline in 2021 for unknown reasons, which was 5 years after its disappearance, SolMiRe Reborn is a complete rewritten version of SolMiRe designed for modern browsers, just like you would exactly do on the original website. The original site was based on PHP, so it was rewritten in Node.js for better processing and maximum security.

## Core Features

### Available

- Web based interface
- MIDI to MP3 conversion
- Soundfont selection
- MP3 bitrate selection

### Not Available

Just like the original site, some features may not be added until further notice.
- MIDI Archive - likely we won't be doing that anymore, so we can protect their privacy.
- MIDI Search - this one too.
- MIDI Editor - who needs that?
- MIDI to Sheet Music
- MIDI Chords Finder
- Soundfont Tester
- Reverb, Audio Effects, Tempo, Tonality, Quick Preview and Genre Selection
- Audio Waveform Preview Images

### Additions

Unlike the original site, the rewritten version has more features, only available at full-stack.
- Extra soundfonts - you use more than 24 boring soundfonts. You can add more soundfonts by just adding or replacing them into a valid directory.
- Support for uploading and processing .midi and .kar files - the original site only allowed you to upload a .mid file, and nothing more. Karaoke lyrics for .kar files are not implemented.
- Automatic MIDI file counting - it applies to every link you visit, and it works the same as the original. However when processing a MIDI file, your count is automatically updated, so you do not need to refresh it.
- Extra MP3 bitrate - do you want your MIDI conversions look crunchy and low quality? Try 32 kbps!
- Better audio player (uses WaveSurfer.js, audio waveform preview image style)
- No-nonsense result redirection - instead of redirecting you to a converted result, which puts a lot of effort, SolMiRe Reborn pulls up the conversion results for you instantly, saving you valuable time.
- Job queue system - unlike the original site that lacked queuing system causing your conversions to fail immediately and prone to crashing. But with a queue system on SolMiRe Reborn, it allows you to see your exact position in line, as well as who is waiting behind you, so it doesn't overwhelm the hardware. We have an automatic two-minute timeout, too. In default, the maximum amount of requests you can make is 50 per queue, but you can change it later.
- Hardened security - prevent hackers from finding the ways to gain unauthorized system access by misusing APIs, such as reserved filenames, path traversals and illegal characters.
- Better file handling - whether you want to turn a MIDI file into an orchestral rendition, the system will detect if it's a MIDI file, what's the possible song length and how much size does your MIDI file have. It's useful for preventing the bad actors and hackers from manipulating or misusing MIDI files.

## Getting Started

### Prerequisites

- **Node.js** (v14.0.0 or higher) and **npm**
- **ffmpeg** (required by fluent-ffmpeg for audio processing - FFmpeg is not included in this repository, meaning you have to download it manually from the official FFmpeg website or anywhere else)
- **fluidsynth** (must be downloaded manually - not bundled in the repository)
- **Soundfonts (.sf2)** (must be downloaded separately - see below)

### Installing

1. Clone the repository:

```bash
git clone https://github.com/onutemaster777/solmire-reborn
cd solmire-reborn
```

2. Install Node.js dependencies:

```bash
npm install
```

3. **Download and place FluidSynth (the soundfont engine):**
- Download the FluidSynth release for your operating system from the official FluidSynth GitHub releases page.
- Place the FluidSynth files directly into the `master` (root) directory of your cloned repository.

4. **Install FFmpeg:**
- `fluent-ffmpeg` requires the FFmpeg binary to process audio. If you do not have FFmpeg installed on your system, grab a copy from the official FFmpeg website or install it via package manager, depending on what operating system you are using and make sure it is accessible in your system PATH.

5. **Add soundfonts:**
- This repository **does not include any bundled soundfonts** due to file size and licensing.
- Download your own `.sf2` soundfonts online (such as GeneralUser GS, FluidR3_GM, or your downloaded soundfonts from your device), or grab the bundled soundfont pack via the provided download link ([here](https://drive.google.com/file/d/1cJcI0L-RfWe77nIznP9ouoJqw2ME-wGa/view)) and place them into soundfonts folder.
- This bundled soundfont pack is 1.9 GB compressed, includes 40 soundfonts, and takes up 3.4 GB when uncompressed, so make sure you have enough free disk space when extracting it.

6. Start the application:
```bash
npm start
```
## License

Distributed under the MIT License. See LICENSE for details.

### Contributing

Contributions are welcome - whether you are helping restore missing legacy features or expanding the functionality and its API.

## Acknowledgments

- Built in tribute to the original SolMiRe service (active until 2021) and the MIDI community that kept looking for it.
