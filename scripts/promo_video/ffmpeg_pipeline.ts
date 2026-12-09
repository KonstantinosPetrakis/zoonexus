import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PromoAudioCue, VideoFormatPreset } from './promo_types';

export interface SceneClipResult {
  sceneId: number;
  videoPath: string;
  durationSec: number;
  audioCues: readonly PromoAudioCue[];
}

export interface ScenePipeSession {
  writeFrame: (pngBuffer: Buffer) => Promise<void>;
  finish: () => Promise<void>;
}

export interface MasterEncodeOptions {
  rootDir: string;
  tempDir: string;
  clips: readonly SceneClipResult[];
  outPath: string;
  format: VideoFormatPreset;
  maxSizeMb: number | null;
  renderFps: number;
  outputFps: number;
  includeAudio: boolean;
  musicPath: string | null;
}

export interface ProbeStreamSummary {
  width?: number;
  height?: number;
  codec_name?: string;
  codec_type?: string;
  r_frame_rate?: string;
  pix_fmt?: string;
  duration?: string;
}

export interface ProbeSummary {
  format?: {
    duration?: string;
    size?: string;
  };
  streams?: ProbeStreamSummary[];
}

function runProcess(command: string, args: readonly string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise({ stdout, stderr });
      } else {
        reject(new Error(`${command} exited with code ${code}:\n${stderr.trim()}`));
      }
    });
  });
}

export function startSceneCapturePipe(options: {
  outPath: string;
  renderFps: number;
}): ScenePipeSession {
  const args = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', String(options.renderFps),
    '-i', '-',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-crf', '4',
    '-pix_fmt', 'yuv420p',
    options.outPath,
  ];

  const child = spawn('ffmpeg', args, {
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  let stderrLog = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderrLog += chunk.toString();
  });

  const exitPromise = new Promise<void>((resolvePromise, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise();
      } else {
        reject(new Error(`ffmpeg scene capture failed (${code}):\n${stderrLog.trim()}`));
      }
    });
  });

  return {
    async writeFrame(pngBuffer: Buffer): Promise<void> {
      const ok = child.stdin.write(pngBuffer);
      if (!ok) {
        await once(child.stdin, 'drain');
      }
    },
    async finish(): Promise<void> {
      child.stdin.end();
      await exitPromise;
    },
  };
}

function buildTemporalReductionFilter(renderFps: number, outputFps: number): string {
  const colorNorm = 'scale=in_range=full:out_range=tv,format=yuv420p';
  if (outputFps >= renderFps) {
    return `fps=${outputFps},${colorNorm}`;
  }
  const ratio = renderFps / outputFps;
  if (Math.abs(ratio - Math.round(ratio)) < 0.01 && Math.round(ratio) === 2) {
    // 2:1 integer oversampling + subtle 18/82 shutter blend fed into fps=outputFps for crisp rate control TB
    return `tmix=frames=2:weights='0.18 0.82',fps=${outputFps},${colorNorm}`;
  }
  if (Math.abs(ratio - Math.round(ratio)) < 0.01 && Math.round(ratio) > 2) {
    const step = Math.round(ratio);
    const weights = Array.from({ length: step }, (_, idx) => (idx === step - 1 ? '0.60' : (0.4 / (step - 1)).toFixed(3))).join(' ');
    return `tmix=frames=${step}:weights='${weights}',fps=${outputFps},${colorNorm}`;
  }
  return `tmix=frames=3:weights='0.2 0.3 0.5',fps=${outputFps},${colorNorm}`;
}

function replaceExt(filePath: string, ext: '.mp4' | '.webm'): string {
  const withoutExt = filePath.replace(/\.(mp4|webm)$/i, '');
  return `${withoutExt}${ext}`;
}

function computeTargetVideoKbps(totalDurationSec: number, maxSizeMb: number, audioKbps: number): number {
  // Reserve 7% container/VBR overshoot headroom so output stays strictly <= maxSizeMb
  const safeTotalBits = maxSizeMb * 1024 * 1024 * 8 * 0.93;
  const totalKbps = safeTotalBits / 1000 / Math.max(1, totalDurationSec);
  return Math.max(280, Math.floor(totalKbps - audioKbps));
}

async function encodeSingleTarget(options: {
  rootDir: string;
  tempDir: string;
  clips: readonly SceneClipResult[];
  outPath: string;
  targetFormat: 'mp4' | 'webm';
  maxSizeMb: number | null;
  renderFps: number;
  outputFps: number;
  includeAudio: boolean;
  musicPath: string | null;
}): Promise<ProbeSummary> {
  const { rootDir, tempDir, clips, outPath, targetFormat, maxSizeMb, renderFps, outputFps, includeAudio, musicPath } =
    options;

  const baseInputArgs: string[] = [];
  for (const clip of clips) {
    baseInputArgs.push('-i', clip.videoPath);
  }

  let totalDurationSec = 0;
  const audioInputs: Array<{ delayMs: number; volume: number; synth: boolean; filePath?: string }> = [];

  for (const clip of clips) {
    if (includeAudio) {
      for (const cue of clip.audioCues) {
        const delayMs = Math.max(0, Math.round((totalDurationSec + cue.atSec) * 1000));
        if (cue.asset === '__synth_glass_shatter__') {
          audioInputs.push({ delayMs, volume: cue.volume ?? 1, synth: true });
        } else {
          const filePath = resolve(rootDir, 'packages/client/public', cue.asset);
          if (existsSync(filePath)) {
            audioInputs.push({ delayMs, volume: cue.volume ?? 1, synth: false, filePath });
          }
        }
      }
    }
    totalDurationSec += clip.durationSec;
  }

  const audioInputArgs: string[] = [];
  for (const a of audioInputs) {
    if (a.synth) {
      audioInputArgs.push('-f', 'lavfi', '-i', 'anoisesrc=color=white:amplitude=0.55:duration=0.42:sample_rate=48000');
    } else if (a.filePath) {
      audioInputArgs.push('-i', a.filePath);
    }
  }

  const hasMusic = Boolean(includeAudio && musicPath && existsSync(musicPath));
  const musicInputIdx = clips.length + audioInputs.length;
  if (hasMusic && musicPath) {
    audioInputArgs.push('-i', musicPath);
  }

  const concatInputs = clips.map((_, idx) => `[${idx}:v]`).join('');
  const vFilterTail = buildTemporalReductionFilter(renderFps, outputFps);
  const videoFilter = `${concatInputs}concat=n=${clips.length}:v=1:a=0,${vFilterTail}[vout]`;

  const audioFilterParts: string[] = [];
  const hasSfx = audioInputs.length > 0;
  const hasAudioStream = hasSfx || hasMusic;

  if (hasSfx) {
    const baseInputIdx = clips.length;
    const mixedLabels: string[] = [];

    audioInputs.forEach((a, i) => {
      const inIdx = baseInputIdx + i;
      const outLabel = `a${i}`;
      mixedLabels.push(`[${outLabel}]`);
      if (a.synth) {
        audioFilterParts.push(
          `[${inIdx}:a]highpass=f=2200,bandpass=f=5200:w=2.4,afade=t=in:st=0:d=0.008,afade=t=out:st=0.04:d=0.36,volume=${(a.volume * 1.15).toFixed(2)},aformat=sample_rates=48000:channel_layouts=stereo,adelay=${a.delayMs}|${a.delayMs}[${outLabel}]`
        );
      } else {
        audioFilterParts.push(
          `[${inIdx}:a]volume=${a.volume.toFixed(2)},aformat=sample_rates=48000:channel_layouts=stereo,adelay=${a.delayMs}|${a.delayMs}[${outLabel}]`
        );
      }
    });

    if (hasMusic) {
      audioFilterParts.push(
        `${mixedLabels.join('')}amix=inputs=${audioInputs.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${totalDurationSec.toFixed(3)},asplit=2[sfx_mix][sfx_sc]`
      );
      audioFilterParts.push(
        `[${musicInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.58[bgm_lvl]`,
        `[bgm_lvl][sfx_sc]sidechaincompress=threshold=0.03:ratio=2.8:attack=25:release=300[bgm_ducked]`,
        `[sfx_mix][bgm_ducked]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`
      );
    } else {
      audioFilterParts.push(
        `${mixedLabels.join('')}amix=inputs=${audioInputs.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`
      );
    }
  } else if (hasMusic) {
    audioFilterParts.push(
      `[${musicInputIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.85,alimiter=limit=0.95[aout]`
    );
  }

  const audioKbps = hasAudioStream ? (targetFormat === 'webm' ? 96 : 128) : 0;
  const audioCodecArgs = hasAudioStream
    ? targetFormat === 'webm'
      ? ['-map', '[aout]', '-c:a', 'libopus', '-b:a', `${audioKbps}k`]
      : ['-map', '[aout]', '-c:a', 'aac', '-b:a', `${audioKbps}k`]
    : ['-an'];

  const colorArgs = [
    '-pix_fmt', 'yuv420p',
    '-color_range', 'tv',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
  ];

  const useTwoPass = maxSizeMb !== null;
  const targetVideoKbps = useTwoPass
    ? computeTargetVideoKbps(totalDurationSec, maxSizeMb, audioKbps)
    : null;

  const videoCodecArgs = (pass?: 1 | 2): string[] => {
    if (targetFormat === 'webm') {
      const bitrateArgs = targetVideoKbps
        ? [
            '-b:v', `${targetVideoKbps}k`,
            '-maxrate', `${Math.round(targetVideoKbps * 1.35)}k`,
            '-bufsize', `${Math.round(targetVideoKbps * 2)}k`,
          ]
        : ['-crf', '24', '-b:v', '0'];
      const speedArgs =
        pass === 1
          ? ['-row-mt', '1', '-cpu-used', '4']
          : ['-row-mt', '1', '-cpu-used', '2', '-auto-alt-ref', '1', '-lag-in-frames', '25'];
      return ['-c:v', 'libvpx-vp9', ...bitrateArgs, ...speedArgs, ...colorArgs];
    }

    const bitrateArgs = targetVideoKbps
      ? [
          '-b:v', `${targetVideoKbps}k`,
          '-maxrate', `${Math.round(targetVideoKbps * 1.35)}k`,
          '-bufsize', `${Math.round(targetVideoKbps * 2)}k`,
        ]
      : ['-crf', '18'];
    return ['-c:v', 'libx264', '-preset', 'slow', ...bitrateArgs, ...colorArgs];
  };

  if (useTwoPass) {
    const passLog = join(tempDir, `ffmpeg2pass_${targetFormat}`);
    const nullSink = process.platform === 'win32' ? 'NUL' : '/dev/null';
    try {
      await runProcess('ffmpeg', [
        '-y',
        ...baseInputArgs,
        '-filter_complex', videoFilter,
        '-map', '[vout]',
        '-an',
        ...videoCodecArgs(1),
        '-pass', '1',
        '-passlogfile', passLog,
        '-f', targetFormat,
        nullSink,
      ]);

      const fullFilters = [videoFilter, ...audioFilterParts].join(';');
      const pass2Args = [
        '-y',
        ...baseInputArgs,
        ...audioInputArgs,
        '-filter_complex', fullFilters,
        '-map', '[vout]',
        ...audioCodecArgs,
        ...videoCodecArgs(2),
        '-pass', '2',
        '-passlogfile', passLog,
        '-t', totalDurationSec.toFixed(3),
      ];
      if (targetFormat === 'mp4') {
        pass2Args.push('-movflags', '+faststart');
      }
      pass2Args.push(outPath);
      await runProcess('ffmpeg', pass2Args);
    } finally {
      await rm(`${passLog}-0.log`, { force: true }).catch(() => {});
      await rm(`${passLog}-0.log.mbtree`, { force: true }).catch(() => {});
    }
  } else {
    const fullFilters = [videoFilter, ...audioFilterParts].join(';');
    const singleArgs = [
      '-y',
      ...baseInputArgs,
      ...audioInputArgs,
      '-filter_complex', fullFilters,
      '-map', '[vout]',
      ...audioCodecArgs,
      ...videoCodecArgs(),
      '-t', totalDurationSec.toFixed(3),
    ];
    if (targetFormat === 'mp4') {
      singleArgs.push('-movflags', '+faststart');
    }
    singleArgs.push(outPath);
    await runProcess('ffmpeg', singleArgs);
  }

  const probeRes = await runProcess('ffprobe', [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    outPath,
  ]);
  return JSON.parse(probeRes.stdout) as ProbeSummary;
}

export async function stitchAndEncodeMaster(options: MasterEncodeOptions): Promise<ProbeSummary[]> {
  if (options.clips.length === 0) {
    throw new Error('Cannot encode master video without any rendered scene clips.');
  }

  const targets: Array<'mp4' | 'webm'> =
    options.format === 'both' ? ['mp4', 'webm'] : [options.format];
  const results: ProbeSummary[] = [];

  for (const targetFormat of targets) {
    const targetPath = replaceExt(options.outPath, `.${targetFormat}`);
    const probe = await encodeSingleTarget({
      ...options,
      outPath: targetPath,
      targetFormat,
    });
    results.push(probe);
  }

  return results;
}
