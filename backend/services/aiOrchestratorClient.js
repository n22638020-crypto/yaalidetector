import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { signServiceHeaders } from '../utils/crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI_RUNNER_PATH = path.resolve(
  __dirname,
  '../../services/ai-orchestrator/app/cli_runner.py'
);

const AGENT_SEQUENCE_METADATA = [
  { agentName: 'CLAIM_EXTRACTION', executionOrder: 1, label: 'Claim Extraction Agent' },
  { agentName: 'EVIDENCE_RESEARCH', executionOrder: 2, label: 'Evidence Research Agent' },
  { agentName: 'SOURCE_VERIFICATION', executionOrder: 3, label: 'Source Verification Agent' },
  { agentName: 'CROSS_VERIFICATION', executionOrder: 4, label: 'Cross-Verification Agent' },
  { agentName: 'BIAS_AND_CONTEXT', executionOrder: 5, label: 'Bias & Context Agent' },
  { agentName: 'REASONING', executionOrder: 6, label: 'Reasoning Agent' },
  { agentName: 'FINAL_VERDICT', executionOrder: 7, label: 'Final Verdict Agent' },
];

function buildRequestBody(payload) {
  return {
    mode: payload.mode || 'url',
    url: payload.url || '',
    claim: payload.claim || '',
    fileName: payload.fileName || '',
    mimeType: payload.mimeType || '',
    fileDataBase64: payload.fileDataBase64 || '',
    toolFocus: payload.toolFocus || 'Media Verification & Deepfake Detection',
    modelName: env.geminiModel,
  };
}

/**
 * Coordinates the Seven-Agent Python AI pipeline:
 * 1) Calls remote FastAPI microservice over signed internal HTTP when PYTHON_AI_SERVICE_URL is configured.
 * 2) Otherwise executes the exact 7 modular Python agents directly via Python 3.11 in-sandbox.
 */
export async function runSevenAgentOrchestrator(payload) {
  if (!env.geminiApiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets to run live AI verification.'
    );
    err.statusCode = 503;
    throw err;
  }

  const requestBody = buildRequestBody(payload);

  if (env.pythonAiServiceUrl) {
    return callRemoteFastApiOrchestrator(requestBody);
  }

  return runLocalPythonCli(requestBody);
}

/**
 * Streaming version of the 7-agent orchestrator forwarding live per-agent progress events.
 */
export async function runSevenAgentOrchestratorStream(payload, onEvent) {
  if (!env.geminiApiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets to run live AI verification.'
    );
    err.statusCode = 503;
    throw err;
  }

  const requestBody = buildRequestBody(payload);

  if (env.pythonAiServiceUrl) {
    if (typeof onEvent === 'function') {
      onEvent({
        type: 'agent_started',
        ...AGENT_SEQUENCE_METADATA[0],
        detail: 'Running seven-agent orchestrator pipeline...',
      });
    }
    const report = await callRemoteFastApiOrchestrator(requestBody);
    if (typeof onEvent === 'function' && Array.isArray(report.agentExecutions)) {
      for (const exec of report.agentExecutions) {
        onEvent({
          type: 'agent_completed',
          agentName: exec.agentName,
          executionOrder: exec.executionOrder,
          status: exec.status,
          latencyMs: exec.latencyMs,
          summary: `${exec.agentName.replace(/_/g, ' ')} finished`,
        });
      }
    }
    return report;
  }

  return runLocalPythonCliStream(requestBody, onEvent);
}

async function callRemoteFastApiOrchestrator(requestBody) {
  const headers = {
    'Content-Type': 'application/json',
    ...signServiceHeaders('express-gateway', {
      mode: requestBody.mode,
      url: requestBody.url,
      claim: requestBody.claim,
      fileName: requestBody.fileName,
      toolFocus: requestBody.toolFocus,
    }),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const resp = await fetch(
      `${env.pythonAiServiceUrl.replace(/\/$/, '')}/internal/ai/orchestrate`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      }
    );
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detailMsg =
        json.detail && typeof json.detail === 'object'
          ? json.detail.error
          : json.detail;
      const msg = detailMsg || json.error || 'Python AI orchestrator error.';
      const err = new Error(String(msg));
      err.statusCode = resp.status >= 400 ? resp.status : 502;
      if (json.detail && typeof json.detail === 'object') {
        err.errorCode = json.detail.errorCode || '';
        err.requiresUpload = Boolean(json.detail.requiresUpload);
        err.errorDetail = json.detail.errorDetail || '';
      } else {
        err.errorCode = json.errorCode || '';
        err.requiresUpload = Boolean(json.requiresUpload);
        err.errorDetail = json.errorDetail || '';
      }
      throw err;
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

function runLocalPythonCli(requestBody) {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [CLI_RUNNER_PATH], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GEMINI_API_KEY: env.geminiApiKey,
        GEMINI_MODEL: env.geminiModel,
        PYTHONUNBUFFERED: '1',
      },
    });

    let stdout = '';
    let stderr = '';
    const timeoutId = setTimeout(() => {
      child.kill('SIGTERM');
      const err = new Error('Python multi-agent pipeline timed out.');
      err.statusCode = 504;
      reject(err);
    }, 120_000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timeoutId);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timeoutId);
      if (code !== 0) {
        const err = new Error(
          stderr.trim() || `Python orchestrator exited with status ${code}`
        );
        err.statusCode = 502;
        reject(err);
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        if (parsed.error) {
          const err = new Error(parsed.error);
          err.statusCode = parsed.statusCode || 502;
          err.errorCode = parsed.errorCode || '';
          err.requiresUpload = Boolean(parsed.requiresUpload);
          err.errorDetail = parsed.errorDetail || '';
          reject(err);
          return;
        }
        resolve(parsed);
      } catch (parseErr) {
        reject(
          new Error(
            `Invalid response from Python orchestrator: ${parseErr.message}`
          )
        );
      }
    });

    child.stdin.write(JSON.stringify(requestBody));
    child.stdin.end();
  });
}

function runLocalPythonCliStream(requestBody, onEvent) {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [CLI_RUNNER_PATH], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GEMINI_API_KEY: env.geminiApiKey,
        GEMINI_MODEL: env.geminiModel,
        PYTHONUNBUFFERED: '1',
      },
    });

    let buffer = '';
    let stderr = '';
    let settled = false;
    let finalReport = null;

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      reject(err);
    };

    const finishSuccess = (report) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(report);
    };

    const timeoutId = setTimeout(() => {
      child.kill('SIGTERM');
      const err = new Error('Python multi-agent pipeline timed out.');
      err.statusCode = 504;
      finishError(err);
    }, 150_000);

    const processLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (parsed.type === 'final_report' && parsed.report) {
        finalReport = parsed.report;
      } else if (parsed.type === 'error') {
        const err = new Error(parsed.error || 'Orchestrator pipeline failed.');
        err.statusCode = parsed.statusCode || 502;
        err.errorCode = parsed.errorCode || '';
        err.requiresUpload = Boolean(parsed.requiresUpload);
        err.errorDetail = parsed.errorDetail || '';
        finishError(err);
      } else if (typeof onEvent === 'function') {
        onEvent(parsed);
      }
    };

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        processLine(line);
        newlineIdx = buffer.indexOf('\n');
      }
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (err) => {
      finishError(err);
    });

    child.on('close', (code) => {
      if (buffer.trim()) {
        processLine(buffer);
      }
      if (settled) return;
      if (finalReport) {
        finishSuccess(finalReport);
        return;
      }
      const err = new Error(
        stderr.trim() || `Python orchestrator exited with status ${code}`
      );
      err.statusCode = 502;
      finishError(err);
    });

    child.stdin.write(JSON.stringify({ ...requestBody, streamEvents: true }));
    child.stdin.end();
  });
}
