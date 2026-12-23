const express = require('express');
const multer = require('multer');
const { execFile } = require('child_process');
const ffmpeg = require('fluent-ffmpeg');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const PORT = 8080;

const ARCHIVE_DIR = path.join(__dirname, 'archive'); // MIDI archive
const OUTPUT_DIR = path.join(__dirname, 'outputs'); // temporary converted MP3 files
const SOUNDFONT_DIR = path.join(__dirname, 'soundfonts'); // useful soundfonts
const PUBLIC_DIR = path.join(__dirname, 'public'); // web server

[ARCHIVE_DIR, OUTPUT_DIR, SOUNDFONT_DIR, PUBLIC_DIR].forEach((dir) => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, {
            recursive: true
        });
        console.log(`Creating missing folder ${dir}`);
    }
});

function clearOutputsOnStartup() {
    try {
        const files = fs.readdirSync(OUTPUT_DIR);
        files.forEach((file) => {
            const filePath = path.join(OUTPUT_DIR, file);
            if (fs.statSync(filePath).isFile()) {
                fs.unlinkSync(filePath);
            }
        });
        if (files.length > 0) {
            console.log(`Deleted ${files.length} temporary converted files.`);
        }
    } catch (err) {
        console.error('Error deleting temporary converted files:', err);
    }
}
clearOutputsOnStartup();

const SOUNDFONT_MAP = {
    SGM2: 'SGM-V2.01.sf2',
    GUS: 'EAWPats.sf2',
    UNISON: 'Unison.sf2',
    CHORIUM: 'chorium.sf2',
    TITANIC: 'Titanic200GM.sf2',
    AWE: 'AWE32.sf2',
    '32MBGM': '32MbGMStereo.sf2',
    A340: 'Airfont340.sf2',
    CADENZA: 'Cadenza.sf2',
    FLUIDR3: 'FluidR3_GM.sf2',
    GENUS: 'GeneralUser1.43.sf2',
    MERLIN: 'MerlinVienna3.sf2',
    XIOAD: 'Xioad.sf2',
    FPD: 'FPD98.sf2',
    REALITY: 'Reality.sf2',
    YXG: 'Yamaha S-YXG50.sf2',
    ARACHNO: 'Arachno1.0.sf2',
    TIMBERS: 'TimbresOfHeaven3.4.sf2',
    SUPERMARIO64: 'SM64SF_V3.sf2',
    OMEGA: 'OmegaGMGS2.sf2',
    '8EMU': '8MBGMGS.sf2',
    ALCATEL: 'AlcatelOT535.sf2',
    MSM5105: 'CMX 1.1.sf2',
    MSM6050: 'CMX 3.0.sf2',
    CMX41: 'CMX 4.1.sf2',
    LGCOOKIE: 'LG_T310.sf2',
    ADLWOPL: 'libADLMIDI.sf2',
    MARIOPARTY: 'MarioPartyFullpack.sf2',
    MCPMA7: 'MCP-MA7.sf2',
    MOSS: 'MDelta6M.sf2',
    MIDRADIO: 'MidRadio.sf2',
    RAZR: 'Motorola RAZR V3.sf2',
    STRIX: 'HL4MGM.sf2',
    PITAYA: 'Pitayafont.sf2',
    SC55: 'SC-55.sf2',
    NEC: 'rt_player_4.sf2',
    SGT: 'SgtPepperArc360 V2.sf2',
    NOKIA2600: 'Tongbao Bank.sf2',
    TOUHOU: 'Touhou.sf2',
    YAMAHAXG: 'Yamaha DB50XG.sf2'
};

const ALLOWED_BITRATES = ['32', '64', '96', '128', '192', '256', '320'];
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB limit, so it doesn't choke the storage space
const MAX_MIDI_DURATION_SEC = 15 * 60; // 15 minutes for MIDI song length

const WINDOWS_RESERVED_NAMES = new Set([
            'CON', 'PRN', 'AUX', 'NUL',
            'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
            'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
        ]);

const MAX_CONCURRENT_JOBS = 1;
const MAX_QUEUE_LENGTH = 50;
const jobs = new Map();

class ConversionQueue {
    constructor(concurrency = 1, maxQueue = 50) {
        this.concurrency = concurrency;
        this.maxQueue = maxQueue;
        this.running = 0;
        this.queue = [];
    }

    enqueue(jobId, taskFn) {
        if (this.running >= this.concurrency && this.queue.length >= this.maxQueue) {
            throw new Error('The queue is currently full. Please wait for a bit and try again.');
        }

        this.queue.push({
            jobId,
            taskFn
        });
        this.processNext();
    }

    getStats(jobId) {
        const job = jobs.get(jobId);
        if (!job)
            return null;

        const totalWaiting = this.queue.length;
        const queueIndex = this.queue.findIndex((item) => item.jobId === jobId);

        return {
            status: job.status,
            position: queueIndex !== -1 ? queueIndex + 1 : 0,
            totalWaiting,
            result: job.result || null,
            error: job.error || null,
        };
    }

    async processNext() {
        if (this.running >= this.concurrency || this.queue.length === 0) {
            return;
        }

        const {
            jobId,
            taskFn
        } = this.queue.shift();
        const job = jobs.get(jobId);
        if (job)
            job.status = 'processing';
        this.running++;

        try {
            const result = await taskFn();
            if (job) {
                job.status = 'done';
                job.result = result;
            }
        } catch (err) {
            if (job) {
                job.status = 'error';
                job.error = err.message || 'Conversion failed.';
            }
        }
        finally {
            this.running--;
            this.processNext();
        }
    }
}

const conversionQueue = new ConversionQueue(MAX_CONCURRENT_JOBS, MAX_QUEUE_LENGTH);

setInterval(() => {
    const cutoff = Date.now() - 15 * 60 * 1000;
    for (const[id, job]of jobs.entries()) {
        if (job.createdAt < cutoff) {
            jobs.delete(id);
        }
    }
}, 5 * 60 * 1000);

function isSuspiciousFilename(rawFilename) {
    if (!rawFilename || typeof rawFilename !== 'string')
        return true;

    if (rawFilename.includes('\0') || rawFilename.includes('/') || rawFilename.includes('\\') || rawFilename.includes('..')) {
        return true;
    }

    if (/[<>:"|?*\x00-\x1F]/.test(rawFilename)) {
        return true;
    }

    if (/[. ]$/.test(rawFilename)) {
        return true;
    }

    const firstSegment = path.parse(rawFilename).name.split('.')[0].trim().toUpperCase();
    if (!firstSegment || WINDOWS_RESERVED_NAMES.has(firstSegment)) {
        return true;
    }

    return false;
}

function sanitizeMidiFilename(rawFilename) {
    const baseWithExt = path.basename(rawFilename);
    const rawExt = path.extname(baseWithExt).toLowerCase();
    const safeExt = ['.mid', '.midi', '.kar'].includes(rawExt) ? rawExt : '.mid';

    let safeBase = path.parse(baseWithExt).name
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^[._-]+|[._-]+$/g, '');

    if (!safeBase) {
        safeBase = 'midi_file';
    }

    safeBase = safeBase.slice(0, 80);

    return {
        safeBase,
        safeExt,
        safeFilename: `${safeBase}${safeExt}`,
    };
}

function isPathInside(baseDir, targetPath) {
    const resolvedBase = path.resolve(baseDir) + path.sep;
    const resolvedTarget = path.resolve(targetPath);
    return resolvedTarget.startsWith(resolvedBase);
}

function isValidMidiHeader(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 14)
        return false;
    const header = buffer.subarray(0, 4).toString('ascii');
    return header === 'MThd' || header === 'RIFF';
}

function getMidiDurationSeconds(buffer) {
    let offset = 0;

    if (buffer.subarray(0, 4).toString('ascii') === 'RIFF') {
        const mthdIdx = buffer.indexOf('MThd', 12, 'ascii');
        if (mthdIdx === -1)
            throw new Error('Invalid MIDI container.');
        offset = mthdIdx;
    }

    if (offset + 14 > buffer.length || buffer.subarray(offset, offset + 4).toString('ascii') !== 'MThd') {
        throw new Error('Invalid MIDI header.');
    }

    const headerLen = buffer.readUInt32BE(offset + 4);
    const format = buffer.readUInt16BE(offset + 8);
    const division = buffer.readUInt16BE(offset + 12);
    offset += 8 + headerLen;

    const isSmpte = (division & 0x8000) !== 0;
    let ticksPerSecond = 0;
    let ppq = 480;

    if (isSmpte) {
        const rawFps = (division >> 8) & 0xff;
        const fps = rawFps >= 128 ? 256 - rawFps : rawFps;
        const actualFps = fps === 29 ? 29.97 : fps;
        const ticksPerFrame = division & 0xff;
        ticksPerSecond = actualFps * ticksPerFrame;
    } else {
        ppq = division || 480;
    }

    function readVarLen(buf, pos, end) {
        let val = 0;
        let bytesRead = 0;
        while (pos + bytesRead < end) {
            const b = buf[pos + bytesRead];
            val = (val << 7) | (b & 0x7f);
            bytesRead++;
            if ((b & 0x80) === 0)
                break;
            if (bytesRead >= 4)
                break;
        }
        return {
            value: val,
            length: bytesRead
        };
    }

    const tempoEvents = [];
    let maxMusicalTick = 0;
    let format2TotalSeconds = 0;
    while (offset + 8 <= buffer.length) {
        const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
        const chunkLen = buffer.readUInt32BE(offset + 4);
        offset += 8;

        const trackEnd = Math.min(offset + chunkLen, buffer.length);
        if (chunkId !== 'MTrk') {
            offset = trackEnd;
            continue;
        }

        let pos = offset;
        let absTick = 0;
        let lastEventTick = 0;
        let runningStatus = 0;
        const trackTempos = [];
        while (pos < trackEnd) {
            const delta = readVarLen(buffer, pos, trackEnd);
            pos += delta.length;
            absTick += delta.value;
            if (pos >= trackEnd)
                break;

            let status = buffer[pos];
            if (status < 0x80) {
                if (!runningStatus)
                    break;
                status = runningStatus;
            } else {
                pos++;
                if (status < 0xf0) {
                    runningStatus = status;
                } else if (status < 0xf8) {
                    runningStatus = 0;
                }
            }

            if (status === 0xff) {
                // Meta Event
                if (pos >= trackEnd)
                    break;
                const metaType = buffer[pos++];
                const metaLen = readVarLen(buffer, pos, trackEnd);
                pos += metaLen.length;

                if (metaType === 0x2f) {
                    break;
                }

                if (metaType === 0x51 && metaLen.value === 3 && pos + 3 <= trackEnd) {
                    const usPerQuarter = (buffer[pos] << 16) | (buffer[pos + 1] << 8) | buffer[pos + 2];
                    if (usPerQuarter > 0) {
                        trackTempos.push({
                            tick: absTick,
                            usPerQuarter
                        });
                    }
                }
                pos += metaLen.value;
            } else if (status === 0xf0 || status === 0xf7) {
                const sysLen = readVarLen(buffer, pos, trackEnd);
                pos += sysLen.length + sysLen.value;
            } else if (status >= 0xf1 && status <= 0xfe) {
                if (status === 0xf2) {
                    pos += 2;
                } else if (status === 0xf1 || status === 0xf3) {
                    pos += 1;
                }
            } else {
                lastEventTick = absTick;
                const cmd = status & 0xf0;
                if (cmd === 0xc0 || cmd === 0xd0) {
                    pos += 1;
                } else {
                    pos += 2;
                }
            }
        }

        if (format === 2) {
            format2TotalSeconds += computeTrackSeconds(lastEventTick, trackTempos, isSmpte, ticksPerSecond, ppq);
        } else {
            if (lastEventTick > maxMusicalTick)
                maxMusicalTick = lastEventTick;
            tempoEvents.push(...trackTempos);
        }

        offset = trackEnd;
    }

    if (format === 2) {
        return format2TotalSeconds;
    }

    return computeTrackSeconds(maxMusicalTick, tempoEvents, isSmpte, ticksPerSecond, ppq);
}

function computeTrackSeconds(endTick, tempoEvents, isSmpte, ticksPerSecond, ppq) {
    if (endTick <= 0)
        return 0;
    if (isSmpte) {
        return ticksPerSecond > 0 ? endTick / ticksPerSecond : 0;
    }

    tempoEvents.sort((a, b) => a.tick - b.tick);

    let totalSeconds = 0;
    let lastTick = 0;
    let currentUsPerQuarter = 500000;

    for (const ev of tempoEvents) {
        if (ev.tick > endTick)
            break;
        if (ev.tick > lastTick) {
            totalSeconds += ((ev.tick - lastTick) / ppq) * (currentUsPerQuarter / 1_000_000);
            lastTick = ev.tick;
        }
        currentUsPerQuarter = ev.usPerQuarter;
    }

    if (endTick > lastTick) {
        totalSeconds += ((endTick - lastTick) / ppq) * (currentUsPerQuarter / 1_000_000);
    }

    return totalSeconds;
}

function getArchivedMidiCount() {
    try {
        const files = fs.readdirSync(ARCHIVE_DIR);
        return files.filter((f) => /\.(mid|midi|kar)$/i.test(f)).length;
    } catch (err) {
        console.error('Error reading archive directory:', err);
        return 0;
    }
}

function serveHtmlWithCount(filePath, res) {
    fs.readFile(filePath, 'utf8', (err, html) => {
        if (err) {
            return res.status(404).send('Page not found.');
        }
        const formattedCount = getArchivedMidiCount().toLocaleString();
        const updatedHtml = html.replace(
                /(<span[^>]*id="numberOfMidisConverted"[^>]*>).*?(<\/span>)/i,
`$1${formattedCount}$2`);
        res.send(updatedHtml);
    });
}

const upload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, cb) => {
        if (isSuspiciousFilename(file.originalname)) {
            return cb(new Error('Nice try, hacker!'));
        }
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext !== '.mid' && ext !== '.midi' && ext !== '.kar') {
            return cb(new Error('Only .mid, .midi and .kar files are allowed.'));
        }
        cb(null, true);
    },
    limits: {
        fileSize: MAX_FILE_SIZE
    },
});

function renderMidiToWav(midiPath, wavPath, soundfontPath) {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(soundfontPath)) {
            return reject(new Error(`Soundfont file is missing: ${path.basename(soundfontPath)}`));
        }

        const cpuCores = Math.max(1, os.cpus().length);
        const args = [
            '-ni',
            '-o', `synth.cpu-cores=${cpuCores}`,
            '-F', wavPath,
            '-r', '44100',
            soundfontPath,
            midiPath
        ];

        execFile('fluidsynth', args, {
            timeout: 120000
        }, (error, stdout, stderr) => {
            if (error) {
                return reject(new Error(`FluidSynth error: ${stderr || error.message}`));
            }
            resolve(wavPath);
        });
    });
}

function convertWavToMp3(wavPath, mp3Path, bitrate, commentText) {
    return new Promise((resolve, reject) => {
        ffmpeg(wavPath)
        .audioCodec('libmp3lame')
        .audioBitrate(`${bitrate}k`)
        .outputOptions('-id3v2_version', '3')
        .outputOptions('-metadata', `comment=${commentText}`)
        .audioFilters('loudnorm=I=-16:TP=-1.5:LRA=11')
        .audioFilters('silenceremove=stop_periods=-1:stop_duration=1.5:stop_threshold=-70dB')
        .on('end', () => resolve(mp3Path))
        .on('error', (err) => reject(new Error(`FFmpeg error: ${err.message}`)))
        .save(mp3Path);
    });
}

const garbageOutputDel = 60 * 60 * 1000;
setInterval(() => {
    const now = Date.now();
    fs.readdir(OUTPUT_DIR, (err, files) => {
        if (err)
            return;
        files.forEach((file) => {
            const filePath = path.join(OUTPUT_DIR, file);
            fs.stat(filePath, (statErr, stats) => {
                if (!statErr && now - stats.mtimeMs > garbageOutputDel) {
                    fs.unlink(filePath, (unlinkErr) => {
                        if (!unlinkErr)
                            console.log(`Converted MP3 file is expired, removing it. File: ${file}`);
                    });
                }
            });
        });
    });
}, 5 * 60 * 1000);

app.get(['/', '/index.html'], (req, res) => {
    serveHtmlWithCount(path.join(PUBLIC_DIR, 'index.html'), res);
});

app.get('/converter.html', (req, res) => {
    serveHtmlWithCount(path.join(PUBLIC_DIR, 'converter.html'), res);
});

app.get('/about.html', (req, res) => {
    serveHtmlWithCount(path.join(PUBLIC_DIR, 'about.html'), res);
});

app.use(express.static(PUBLIC_DIR));
app.use('/outputs', express.static(OUTPUT_DIR));

app.get('/api/status/:jobId', (req, res) => {
    const stats = conversionQueue.getStats(req.params.jobId);
    if (!stats) {
        return res.status(404).json({
            success: false,
            error: 'Conversion job not found or expired.'
        });
    }
    res.json({
        success: true,
        ...stats
    });
});

app.post('/api/convert', (req, res) => {
    upload.single('midiFile')(req, res, (uploadErr) => {
        if (uploadErr) {
            if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({
                    success: false,
                    error: 'Your MIDI file is too large. Maximum allowed MIDI file size is 2 MB.',
                });
            }
            return res.status(400).json({
                success: false,
                error: uploadErr.message || 'Unknown file upload.',
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                error: 'Please select a valid MIDI file.',
            });
        }

        if (req.file.size > MAX_FILE_SIZE) {
            return res.status(413).json({
                success: false,
                error: 'Your MIDI file is too large. Maximum allowed MIDI file size is 2 MB.',
            });
        }

        if (isSuspiciousFilename(req.file.originalname)) {
            return res.status(400).json({
                success: false,
                error: 'Nice try, hacker!',
            });
        }

        if (!isValidMidiHeader(req.file.buffer)) {
            return res.status(400).json({
                success: false,
                error: 'The MIDI file you have uploaded does not have a file header.',
            });
        }

        try {
            const durationSec = getMidiDurationSeconds(req.file.buffer);
            if (!Number.isFinite(durationSec) || durationSec > MAX_MIDI_DURATION_SEC) {
                return res.status(400).json({
                    success: false,
                    error: 'The MIDI file you have uploaded has a longer song length. Maximum allowed song length is 15 minutes.',
                });
            }
        } catch (parseErr) {
            return res.status(400).json({
                success: false,
                error: 'Nice try, hacker!',
            });
        }

        const sfCode = req.body.soundfont && SOUNDFONT_MAP[req.body.soundfont] ? req.body.soundfont : 'SGM2';
        const soundfontPath = path.join(SOUNDFONT_DIR, SOUNDFONT_MAP[sfCode]);

        const bitrate = ALLOWED_BITRATES.includes(req.body.bitrate) ? req.body.bitrate : '128';

        const fileHash = crypto.createHash('md5').update(req.file.buffer).digest('hex');
        const {
            safeBase,
            safeFilename
        } = sanitizeMidiFilename(req.file.originalname);

        const archivedFilename = `${fileHash}_${safeFilename}`;
        const archivedMidiPath = path.join(ARCHIVE_DIR, archivedFilename);

        const uniqueOutputBase = `${fileHash}_${safeBase}-${sfCode}-${bitrate}kbps`;
        const tempWavPath = path.join(OUTPUT_DIR, `${uniqueOutputBase}.wav`);
        const outputMp3Filename = `${uniqueOutputBase}.mp3`;
        const outputMp3Path = path.join(OUTPUT_DIR, outputMp3Filename);

        if (
            !isPathInside(ARCHIVE_DIR, archivedMidiPath) ||
            !isPathInside(OUTPUT_DIR, tempWavPath) ||
            !isPathInside(OUTPUT_DIR, outputMp3Path)) {
            return res.status(400).json({
                success: false,
                error: 'Nice try, hacker!',
            });
        }

        if (!fs.existsSync(archivedMidiPath)) {
            fs.writeFileSync(archivedMidiPath, req.file.buffer);
        }

        const expectedResult = {
            downloadUrl: `/outputs/${outputMp3Filename}`,
            downloadName: `${safeBase}_${sfCode}_${bitrate}kbps.mp3`,
            soundfont: sfCode,
            bitrate: `${bitrate} Kbps`,
            totalConverted: getArchivedMidiCount().toLocaleString(),
            expiresIn: 'one hour',
        };

        if (fs.existsSync(outputMp3Path)) {
            return res.json({
                success: true,
                status: 'done',
                result: expectedResult,
            });
        }

        const jobId = crypto.randomBytes(12).toString('hex');
        jobs.set(jobId, {
            status: 'queued',
            createdAt: Date.now()
        });

        try {
            conversionQueue.enqueue(jobId, async() => {
                try {
                    if (!fs.existsSync(outputMp3Path)) {
                        const comment = `Converted with SolMiRe Rewritten (SoundFont: ${sfCode})`;
                        await renderMidiToWav(archivedMidiPath, tempWavPath, soundfontPath);
                        await convertWavToMp3(tempWavPath, outputMp3Path, bitrate, comment);
                        if (fs.existsSync(tempWavPath))
                            fs.unlinkSync(tempWavPath);
                    }
                    return {
                        ...expectedResult,
                        totalConverted: getArchivedMidiCount().toLocaleString(),
                    };
                } catch (err) {
                    if (fs.existsSync(tempWavPath))
                        fs.unlinkSync(tempWavPath);
                    if (fs.existsSync(outputMp3Path))
                        fs.unlinkSync(outputMp3Path);
                    console.error('Conversion failed:', err);
                    throw new Error(err.message || 'Conversion failed.');
                }
            });

            const stats = conversionQueue.getStats(jobId);
            return res.json({
                success: true,
                jobId,
                ...stats,
            });
        } catch (queueErr) {
            jobs.delete(jobId);
            return res.status(503).json({
                success: false,
                error: queueErr.message,
            });
        }
    });
});

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});