import { createWriteStream, rmSync, statSync } from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { UpdateCheckResult, UpdateInfo } from '../src/shared/types';

const REPO_OWNER = 'tyDURDEN1210';
const REPO_NAME = 'DialForge';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;
const LATEST_RELEASE_WEB = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/latest`;

interface GitHubReleaseAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
}

interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAsset[];
}

export function parseSemver(raw: string): [number, number, number] {
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function isNewerVersion(remoteTag: string, currentVersion: string): boolean {
  const r = parseSemver(remoteTag);
  const c = parseSemver(currentVersion);
  for (let i = 0; i < 3; i++) {
    if (r[i] > c[i]) return true;
    if (r[i] < c[i]) return false;
  }
  return false;
}

async function getElectronNet(): Promise<typeof import('electron').net | null> {
  try {
    const electron = await import('electron');
    if (electron?.net && typeof electron.net.fetch === 'function') {
      return electron.net;
    }
  } catch {
    // running outside Electron (e.g. Node unit check)
  }
  return null;
}

function fetchJsonNode(url: string, userAgent: string, timeoutMs = 10000): Promise<GitHubReleasePayload> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/vnd.github+json',
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          fetchJsonNode(res.headers.location, userAgent, timeoutMs).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`GitHub API HTTP ${res.statusCode}`));
          return;
        }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw) as GitHubReleasePayload);
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Update check timed out')));
    req.on('error', reject);
  });
}

async function fetchJsonWithElectronOrNode(url: string, userAgent: string, timeoutMs = 10000): Promise<GitHubReleasePayload> {
  const net = await getElectronNet();
  if (net) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await net.fetch(url, {
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/vnd.github+json',
          'Cache-Control': 'no-cache',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`GitHub API HTTP ${res.status}`);
      }
      return (await res.json()) as GitHubReleasePayload;
    } finally {
      clearTimeout(timer);
    }
  }
  return fetchJsonNode(url, userAgent, timeoutMs);
}

function resolveRedirectNode(url: string, userAgent: string, timeoutMs = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': userAgent }, timeout: timeoutMs }, (res) => {
      res.resume();
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        resolve(res.headers.location);
        return;
      }
      reject(new Error(`Redirect check HTTP ${res.statusCode}`));
    });
    req.on('timeout', () => req.destroy(new Error('Redirect check timed out')));
    req.on('error', reject);
  });
}

async function fetchLatestViaRedirect(currentVersion: string): Promise<UpdateCheckResult> {
  const userAgent = `DialForge/${currentVersion}`;
  let finalUrl = '';

  const net = await getElectronNet();
  if (net) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await net.fetch(LATEST_RELEASE_WEB, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': userAgent, 'Cache-Control': 'no-cache' },
        signal: controller.signal,
      });
      finalUrl = res.url || '';
    } finally {
      clearTimeout(timer);
    }
  } else {
    finalUrl = await resolveRedirectNode(LATEST_RELEASE_WEB, userAgent);
  }

  const m = finalUrl.match(/\/releases\/tag\/(v?\d+\.\d+\.\d+)/i);
  if (!m) {
    throw new Error('Could not parse latest release tag');
  }
  const tag = m[1];
  const latestClean = tag.replace(/^v/i, '');
  if (!isNewerVersion(tag, currentVersion)) {
    return { status: 'up-to-date' };
  }

  const assetName = `DialForge-Setup-${latestClean}.exe`;
  return {
    status: 'available',
    info: {
      currentVersion: currentVersion.replace(/^v/i, ''),
      latestVersion: latestClean,
      title: `DialForge v${latestClean}`,
      notes: 'A new version of DialForge is available on GitHub Releases. Click Update Now to install.',
      downloadUrl: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/${tag}/${assetName}`,
      releaseUrl: finalUrl,
      assetName,
      assetSize: 0,
    },
  };
}

export function parseUpdateFromRelease(release: GitHubReleasePayload, currentVersion: string): UpdateInfo | null {
  if (!release || release.draft || release.prerelease || !release.tag_name) return null;
  if (!isNewerVersion(release.tag_name, currentVersion)) return null;

  const assets = Array.isArray(release.assets) ? release.assets : [];
  const exeAsset =
    assets.find((a) => a.name && /^DialForge-Setup-.*\.exe$/i.test(a.name) && a.browser_download_url) ||
    assets.find((a) => a.name && /\.exe$/i.test(a.name) && a.browser_download_url);

  return {
    currentVersion: currentVersion.replace(/^v/i, ''),
    latestVersion: release.tag_name.replace(/^v/i, ''),
    title: release.name || `DialForge ${release.tag_name}`,
    notes: (release.body || 'Bug fixes and improvements.').trim(),
    downloadUrl: exeAsset?.browser_download_url || '',
    releaseUrl: release.html_url || LATEST_RELEASE_WEB,
    assetName: exeAsset?.name || '',
    assetSize: exeAsset?.size || 0,
  };
}

export async function checkForUpdatesDetailed(currentVersion: string): Promise<UpdateCheckResult> {
  try {
    const release = await fetchJsonWithElectronOrNode(LATEST_RELEASE_API, `DialForge/${currentVersion}`);
    if (!release || release.draft || release.prerelease || !release.tag_name) {
      return { status: 'up-to-date' };
    }
    const info = parseUpdateFromRelease(release, currentVersion);
    if (info) return { status: 'available', info };
    return { status: 'up-to-date' };
  } catch (apiErr) {
    // Fallback to web redirect check (bypasses GitHub API rate limits)
    try {
      return await fetchLatestViaRedirect(currentVersion);
    } catch (redirectErr) {
      const msg =
        apiErr instanceof Error
          ? apiErr.message
          : redirectErr instanceof Error
            ? redirectErr.message
            : 'Network error';
      return { status: 'error', error: msg };
    }
  }
}

export async function checkForUpdates(currentVersion: string): Promise<UpdateInfo | null> {
  const res = await checkForUpdatesDetailed(currentVersion);
  return res.status === 'available' && res.info ? res.info : null;
}

function downloadWithNode(
  url: string,
  destPath: string,
  onProgress: (percent: number, stage: string) => void,
  redirectsLeft = 6,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'DialForge-Updater/1.0' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        downloadWithNode(res.headers.location, destPath, onProgress, redirectsLeft - 1)
          .then(resolve)
          .catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Download failed (HTTP ${res.statusCode})`));
        return;
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let received = 0;
      const out = createWriteStream(destPath);
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (total > 0) {
          const pct = Math.min(99, Math.round((received / total) * 100));
          onProgress(pct, `Downloading installer... ${pct}%`);
        }
      });
      res.pipe(out);
      out.on('finish', () => {
        out.close();
        resolve();
      });
      out.on('error', reject);
    });
    req.on('error', reject);
  });
}

async function downloadWithElectronOrNode(
  url: string,
  destPath: string,
  onProgress: (percent: number, stage: string) => void,
): Promise<void> {
  const net = await getElectronNet();
  if (net) {
    const res = await net.fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'DialForge-Updater/1.0' },
    });
    if (!res.ok || !res.body) {
      throw new Error(`Download failed (HTTP ${res.status})`);
    }
    const total = parseInt(res.headers.get('content-length') || '0', 10);
    const reader = res.body.getReader();
    const out = createWriteStream(destPath);
    let received = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          out.write(Buffer.from(value));
          if (total > 0) {
            const pct = Math.min(99, Math.round((received / total) * 100));
            onProgress(pct, `Downloading installer... ${pct}%`);
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve());
        out.on('error', reject);
      });
      return;
    } catch (err) {
      out.destroy();
      throw err;
    }
  }
  return downloadWithNode(url, destPath, onProgress);
}

export async function downloadAndLaunchUpdate(
  info: UpdateInfo,
  onProgress: (percent: number, stage: string) => void,
): Promise<{ ok: boolean; error?: string }> {
  if (!info.downloadUrl) {
    return { ok: false, error: 'No Windows installer asset found on this release.' };
  }
  const safeName = (info.assetName || `DialForge-Setup-${info.latestVersion}.exe`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const destPath = path.join(os.tmpdir(), safeName);

  try {
    rmSync(destPath, { force: true });
    onProgress(1, 'Connecting to GitHub Releases...');
    await downloadWithElectronOrNode(info.downloadUrl, destPath, onProgress);

    const size = statSync(destPath).size;
    if (size < 1_000_000) {
      rmSync(destPath, { force: true });
      throw new Error('Downloaded installer appears incomplete.');
    }

    onProgress(100, 'Launching installer...');
    const child = spawn(destPath, [], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return { ok: true };
  } catch (err) {
    rmSync(destPath, { force: true });
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
